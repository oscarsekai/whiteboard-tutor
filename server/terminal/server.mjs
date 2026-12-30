// 本機 server：白板頁、SSE 串流、收事件。
// 檔案是唯一正本：server 輪詢 commands.jsonl／events.jsonl 的新行再推給白板頁。
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { builtInTutor, FILES, LessonError, readLessonHead, withTerminalLock, pidAlive, nowIso } from '../library/store.mjs';
import { learnerBlueprint } from '../library/blueprint.ts';
import { hasEnded, latestTurn } from '../../shared/board/history.ts';
import { postEvent, postTutor } from '../classroom/events.mjs';
import { fontAt } from '../page/fonts.ts';
import { frameCsp, newNonce, pageCsp } from '../page/limits.ts';
import { buildPage, framePage } from '../page/page.ts';
import { terminalReview } from '../review/review.mjs';
import { createIllustrator } from '../classroom/illustrate.mjs';
import { addMaterialFile, addMaterialUrl } from './materials.mjs';
import { FRAME_PATH } from '../../shared/board/interactive.ts';
import { MATERIAL_MAX_BYTES, MATERIAL_TOO_BIG } from '../../shared/rules.ts';

const DEFAULT_PORT = 4317;
const POLL_MS = 80;
const FLUSH_WAIT_MS = 2000;

/** server.json 的內容；沒有檔案時 null。內容壞掉（例如寫到一半被強制結束）也當成沒有 server。 */
function readServerInfo(dir) {
  let text;
  try {
    text = fs.readFileSync(path.join(dir, FILES.server), 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw e;
  }
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** 從上次讀到的位置往後讀完整的行。 */
function tailer(file) {
  let offset = 0;
  return () => {
    let fd;
    try {
      fd = fs.openSync(file, 'r');
    } catch (e) {
      if (e.code === 'ENOENT') return [];
      throw e;
    }
    try {
      const size = fs.fstatSync(fd).size;
      if (size <= offset) return [];
      const buf = Buffer.alloc(size - offset);
      fs.readSync(fd, buf, 0, buf.length, offset);
      const end = buf.lastIndexOf(0x0a);
      if (end < 0) return [];
      offset += end + 1;
      return buf.subarray(0, end).toString('utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
    } finally {
      fs.closeSync(fd);
    }
  };
}

function listenOn(server, port, host) {
  return new Promise((resolve, reject) => {
    const onError = (e) => {
      server.off('listening', onOk);
      reject(e);
    };
    const onOk = () => {
      server.off('error', onError);
      resolve(server.address().port);
    };
    server.once('error', onError).once('listening', onOk);
    server.listen({ port, host, ipv6Only: true });
  });
}

/** 只聽本機。`localhost` 可能對到 IPv4 或 IPv6，兩邊都要打得開；這台電腦不能用 IPv6 時只聽 IPv4。回傳 port。 */
async function listen([v4, v6], wanted) {
  for (let tries = 0; ; tries++) {
    const port = await listenOn(v4, wanted, '127.0.0.1');
    try {
      await listenOn(v6, port, '::1');
      return port;
    } catch (e) {
      if (e.code !== 'EADDRINUSE') return port;
      // 另一邊被別的程式占用：瀏覽器可能連到那個程式，整個換一個 port
      await new Promise((r) => v4.close(r));
      if (wanted !== 0 || tries >= 20) throw e;
    }
  }
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > 1_000_000) {
        reject(new LessonError('請求太大', { status: 413 }));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

/** 讀上傳的檔案。超過上限時把剩下的讀完丟掉再回 413，白板頁才收得到原因（中途斷線只會看到連線錯誤）。 */
function readUpload(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size <= limit) chunks.push(c);
    });
    req.on('end', () => (size > limit ? reject(new LessonError(MATERIAL_TOO_BIG, { status: 413 })) : resolve(Buffer.concat(chunks))));
    req.on('error', reject);
  });
}

const parseJson = (text) => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

/**
 * 這個請求為什麼不能收；可以收時 null。別的網站也能叫瀏覽器送請求到這台電腦，所以只認自己的網址：
 * Host 不對是網域名稱被改指到本機，Origin 不對是別的網頁送的。互動圖的隔離框什麼都不連，它的 Origin（null）不用放行。
 */
function whyRefused(req) {
  const { host, origin } = req.headers;
  const port = req.socket.localPort;
  if (!['localhost', '127.0.0.1', '[::1]'].some((name) => host === `${name}:${port}`)) return `請用 http://localhost:${port}/ 打開`;
  return origin === undefined || origin === `http://${host}` ? null : '不接受其他網站送來的請求';
}

const sse = (res, event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);

/** `serve`：開 server、寫 server.json；收到 SIGINT／SIGTERM 時先把已寫入的指令推完、等還在生的插圖、匯出複習包，再結束。 */
export async function serve(dir, { port } = {}) {
  const existing = readServerInfo(dir);
  if (existing && existing.pid !== process.pid && pidAlive(existing.pid)) {
    throw new LessonError(`這堂課已經有 server 在跑（pid ${existing.pid}，port ${existing.port}）`);
  }
  const commands = [];
  const events = [];
  const clients = new Set();
  const readNewCommands = tailer(path.join(dir, FILES.commands));
  const readNewEvents = tailer(path.join(dir, FILES.events));
  const illustrator = createIllustrator(dir, (key, entry) => {
    for (const res of clients) sse(res, 'asset', { key, ...entry });
  });

  // 先推事件再推指令：同一次輪詢裡兩邊都有新行時，事件一定比回應它的指令早發生
  // （收尾回合要在 lesson_ended 之後才送得出去），頁面才不會先播收尾回合、又被下課打斷
  const poll = () => {
    for (const e of readNewEvents()) {
      events.push(e);
      const kind = e.name === 'learner_said' ? 'student' : e.name === 'lesson_ended' ? 'ended' : e.name === 'tutor_changed' ? 'tutor' : null;
      if (kind) for (const res of clients) sse(res, kind, e);
    }
    for (const c of readNewCommands()) {
      commands.push(c);
      for (const res of clients) sse(res, 'command', c);
      illustrator.see(c);
    }
  };

  /** 這一頁只認得內建老師；選的是自訂的時由內建的講，課程的紀錄不改。 */
  const headForTerminal = () => {
    const head = readLessonHead(dir);
    return { ...head, tutor: builtInTutor(head.tutor) };
  };

  const replayState = () => {
    const latest = latestTurn(commands);
    return {
      latestTurn: latest,
      answered: latest >= 1 && events.some((e) => e.name === 'learner_said' && e.turn === latest),
      ended: hasEnded(events),
      finalDone: commands.some((c) => c.closing),
    };
  };

  const send = (res, status, body, type = 'application/json; charset=utf-8') => {
    res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' });
    res.end(type.startsWith('application/json') ? JSON.stringify(body) : body);
  };

  const answer = async (req, res) => {
    const refused = whyRefused(req);
    if (refused) return send(res, 403, { error: refused });
    const url = URL.parse(req.url, 'http://127.0.0.1');
    if (!url) return send(res, 400, { error: '網址不對' }); // 例如 //
    const nonce = newNonce();
    res.setHeader('content-security-policy', pageCsp({ origin: `http://${req.headers.host}`, script: `'nonce-${nonce}'` }));
    try {
      if (req.method === 'GET' && url.pathname === '/') {
        send(res, 200, buildPage({ mode: 'live', data: { head: headForTerminal() }, nonce }), 'text/html; charset=utf-8');
      } else if (req.method === 'GET' && url.pathname === FRAME_PATH) {
        res.setHeader('content-security-policy', frameCsp(nonce));
        send(res, 200, framePage(nonce), 'text/html; charset=utf-8');
      } else if (req.method === 'GET' && fontAt(url.pathname)) {
        res.writeHead(200, { 'content-type': 'font/woff2', 'cache-control': 'max-age=86400' });
        res.end(fs.readFileSync(fontAt(url.pathname)));
      } else if (req.method === 'GET' && url.pathname === '/stream') {
        poll();
        res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', connection: 'keep-alive' });
        res.write('retry: 1000\n\n');
        for (const c of commands) sse(res, 'replay', c);
        for (const [key, entry] of Object.entries(illustrator.assets)) sse(res, 'asset', { key, ...entry });
        sse(res, 'replay_done', replayState());
        clients.add(res);
        req.on('close', () => clients.delete(res));
      } else if (req.method === 'POST' && url.pathname === '/event') {
        const ev = await postEvent(dir, parseJson(await readBody(req)));
        poll();
        send(res, 200, { seq: ev.seq });
      } else if (req.method === 'POST' && url.pathname === '/tutor') {
        await postTutor(dir, parseJson(await readBody(req)));
        poll();
        send(res, 200, {});
      } else if (req.method === 'POST' && url.pathname === '/material/file') {
        // 匯入的檔案：本文是檔案原始內容，原檔名與學習者打的那句話放在網址參數
        const data = await readUpload(req, MATERIAL_MAX_BYTES);
        const p = url.searchParams;
        const ev = await addMaterialFile(dir, { name: p.get('name') ?? '', data, text: p.get('text') ?? '', forTurn: Number(p.get('forTurn') ?? NaN), clientId: p.get('clientId') ?? undefined });
        poll();
        send(res, 200, { seq: ev.seq, name: ev.material.name });
      } else if (req.method === 'POST' && url.pathname === '/material/url') {
        const body = parseJson(await readBody(req));
        if (!body || typeof body !== 'object' || Array.isArray(body)) throw new LessonError('要是 JSON 物件', { status: 400 });
        const ev = await addMaterialUrl(dir, body);
        poll();
        send(res, 200, { seq: ev.seq, url: ev.material.url });
      } else if (req.method === 'GET' && url.pathname.startsWith('/assets/')) {
        // 只給 assets.json 記成 ready 的檔名，路徑不能跳出 assets/
        const name = decodeURIComponent(url.pathname.slice('/assets/'.length));
        const entry = Object.values(illustrator.assets).find((a) => a.status === 'ready' && a.file === name);
        if (!entry) send(res, 404, { error: 'not found' });
        else {
          res.writeHead(200, { 'content-type': entry.mimeType || 'application/octet-stream', 'cache-control': 'no-store' });
          res.end(fs.readFileSync(path.join(dir, FILES.assetsDir, entry.file)));
        }
      } else if (req.method === 'GET' && url.pathname === '/lesson') {
        send(res, 200, { head: headForTerminal(), blueprint: learnerBlueprint(dir) });
      } else send(res, 404, { error: 'not found' });
    } catch (e) {
      if (e instanceof LessonError) send(res, e.status, { error: e.message });
      else {
        process.stderr.write(`${e.stack || e}\n`);
        if (!res.headersSent) send(res, 500, { error: 'server error' });
        else res.end();
      }
    }
  };
  const servers = [http.createServer(answer), http.createServer(answer)];
  const closeAll = () => {
    for (const s of servers) {
      s.close();
      s.closeAllConnections();
    }
  };

  let actual;
  try {
    actual = await listen(servers, port ?? DEFAULT_PORT);
  } catch (e) {
    if (e.code !== 'EADDRINUSE') throw e;
    if (port !== undefined) throw new LessonError(`port ${port} 已被占用`);
    actual = await listen(servers, 0);
  }
  try {
    // 啟動途中網頁可能開始寫或接手了
    await withTerminalLock(dir, () => fs.writeFileSync(path.join(dir, FILES.server), JSON.stringify({ port: actual, pid: process.pid, startedAt: nowIso() }) + '\n'));
  } catch (e) {
    closeAll();
    throw e;
  }
  const timer = setInterval(poll, POLL_MS);
  const heartbeat = setInterval(() => {
    for (const res of clients) res.write(': ping\n\n');
  }, 15000);

  let stopping = false;
  const shutdown = async () => {
    if (stopping) return;
    stopping = true;
    let failed = false;
    clearInterval(timer);
    clearInterval(heartbeat);
    try {
      poll();
      // 已寫入、還沒推出去的指令先推完，最多等 2 秒
      const deadline = Date.now() + FLUSH_WAIT_MS;
      await Promise.all([...clients].map((res) => new Promise((resolve) => {
        if (!res.writableNeedDrain) return resolve();
        res.once('drain', resolve);
        setTimeout(resolve, Math.max(0, deadline - Date.now()));
      })));
      for (const res of clients) res.end();
      // 還在生的插圖先等它有結果，複習包才內嵌得到剛生好的圖
      await illustrator.settled();
      await withTerminalLock(dir, () => terminalReview(dir)).catch((e) => {
        // 網頁接手或再繼續上的課，複習包歸網頁管，留著上一次的
        if (!(e instanceof LessonError && e.status === 409)) throw e;
      });
    } catch (e) {
      // 收尾出錯仍要刪 server.json 並結束；用非 0 結束碼讓呼叫端知道複習包可能沒產出
      failed = true;
      process.stderr.write(`收尾時出錯：${e.stack || e}\n`);
    } finally {
      const info = readServerInfo(dir);
      if (info && info.pid === process.pid) fs.rmSync(path.join(dir, FILES.server), { force: true });
      closeAll();
      process.exit(failed ? 1 : 0);
    }
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  return { url: `http://localhost:${actual}/` };
}

/** `stop`：對 server.json 記的程序送 SIGTERM，等它結束；沒有 server 在跑時直接成功。 */
export async function stopServer(dir) {
  const info = readServerInfo(dir);
  if (!info) return;
  if (Number.isInteger(info.pid) && pidAlive(info.pid)) {
    process.kill(info.pid, 'SIGTERM');
    // server 收尾會等還在生的插圖（每張最多 60 秒）再匯出複習包
    const deadline = Date.now() + 90_000;
    // server 收尾的最後一步是刪 server.json 再結束；已結束但父程序還沒回收的程序仍會被 kill(0) 當成活著
    while (pidAlive(info.pid) && fs.existsSync(path.join(dir, FILES.server))) {
      if (Date.now() > deadline) throw new LessonError(`server（pid ${info.pid}）90 秒內沒有結束`);
      await new Promise((r) => setTimeout(r, 50));
    }
  }
  // 程序已經不在但留下 server.json（例如被強制結束）：清掉
  fs.rmSync(path.join(dir, FILES.server), { force: true });
}
