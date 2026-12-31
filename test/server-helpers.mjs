// server 測試共用：在背景開 serve、讀 SSE、送 POST /event。
import { spawnSync } from 'node:child_process';
import http from 'node:http';
import net from 'node:net';

/** 給不想用預設 port 的 server：--port 要真的空著才收，選好到開起來之間被搶走就再選一個。 */
async function startOnFreePort(h, dir) {
  for (let left = 5; ; left--) {
    const free = await occupy(0);
    await free();
    try {
      return await launchServer(h, dir, ['--port', String(free.port)]);
    } catch (e) {
      if (!left || !/已被占用/.test(e.stderr ?? '')) throw e;
    }
  }
}

/**
 * 開 serve，等到印出 ready，回傳 {child, url, port, stop}。
 * h.readyMs 是最多等多久；還沒打包過的專案要久一點。
 * 沒指定 --port 時自己選一個空的，不去占預設的 4317；要驗預設值的測試用 withDefaultPort 排隊，再給 defaultPort。
 */
export const startServer = (h, dir, extra = [], { defaultPort = false } = {}) =>
  defaultPort || extra.includes('--port') ? launchServer(h, dir, extra) : startOnFreePort(h, dir);

export const DEFAULT_PORT = 4317;
/** 占著這個 port 的人才能用 4317；程序結束時系統會自己放開。 */
const QUEUE_PORT = 24317;
/** 用到預設 port 的測試在不同的程序裡同時跑：一次只讓一個進來。 */
export async function withDefaultPort(fn) {
  const deadline = Date.now() + 120_000;
  let leave = await occupy(QUEUE_PORT);
  while (!leave) {
    if (Date.now() > deadline) throw new Error(`排不到預設的 port：${QUEUE_PORT} 一直被占用`);
    await new Promise((r) => setTimeout(r, 50));
    leave = await occupy(QUEUE_PORT);
  }
  try {
    return await fn();
  } finally {
    await leave();
  }
}

/** 程序現在的樣子：等了多久、實際用到多少處理器時間、（macOS）停在哪。分得出是卡住，還是電腦太忙輪不到它。 */
function whereStuck(pid) {
  const look = (program, args) => spawnSync(program, args, { encoding: 'utf8', timeout: 10_000 }).stdout ?? '';
  const stack = process.platform === 'darwin' ? look('/usr/bin/sample', [String(pid), '1']).split('\n').slice(0, 60).join('\n') : '';
  return `${look('/bin/ps', ['-o', 'stat,nice,etime,time', '-p', String(pid)])}${stack}`;
}

function launchServer(h, dir, extra) {
  const child = h.start(['serve', dir, ...extra]);
  let out = '';
  let err = '';
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      const seen = whereStuck(child.pid);
      child.kill('SIGKILL'); // 不停掉的話，這個測試檔永遠不會結束
      reject(new Error(`serve 沒有印 ready：${out}${err}\n${seen}`));
    }, h.readyMs ?? 15_000);
    child.stderr.on('data', (d) => (err += d));
    child.stdout.on('data', (d) => {
      out += d;
      const m = /ready (http:\/\/localhost:(\d+)\/)/.exec(out);
      if (m) {
        clearTimeout(timer);
        const exited = new Promise((r) => child.on('close', (code, signal) => r({ code, signal })));
        resolve({
          child,
          url: m[1],
          port: Number(m[2]),
          stdout: () => out,
          exited,
          async stop() {
            if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
            return exited;
          },
        });
      }
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      reject(Object.assign(new Error(`serve 結束了（${code}）：${err}`), { code, stderr: err }));
    });
  });
}

/** 連上 /stream，收集 SSE 訊息。 */
export function openStream(url) {
  const messages = [];
  const waiters = [];
  let closed = false;
  const req = http.get(new URL('stream', url), (res) => {
    res.setEncoding('utf8');
    let buf = '';
    res.on('data', (chunk) => {
      buf += chunk;
      let idx;
      while ((idx = buf.indexOf('\n\n')) >= 0) {
        const block = buf.slice(0, idx);
        buf = buf.slice(idx + 2);
        let event = 'message';
        const data = [];
        for (const line of block.split('\n')) {
          if (line.startsWith('event:')) event = line.slice(6).trim();
          else if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
        }
        if (!data.length) continue;
        messages.push({ event, data: JSON.parse(data.join('\n')) });
        for (const w of waiters.splice(0)) w();
      }
    });
    res.on('end', () => {
      closed = true;
      for (const w of waiters.splice(0)) w();
    });
  });
  req.on('error', () => {});
  return {
    messages,
    get closed() { return closed; },
    close: () => req.destroy(),
    /** 等到收到 n 則訊息，最多 timeout ms。 */
    async until(n, timeout = 1000) {
      const deadline = Date.now() + timeout;
      while (messages.length < n && !closed) {
        const left = deadline - Date.now();
        if (left <= 0) break;
        await new Promise((r) => {
          waiters.push(r);
          setTimeout(r, left);
        });
      }
      return messages.slice(0, n);
    },
  };
}

export function request(url, { method = 'GET', body, raw, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const data = raw ?? (body === undefined ? undefined : JSON.stringify(body));
    const req = http.request(url, { method, headers: { ...(data ? { 'content-type': 'application/json' } : {}), ...headers } }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (d) => (text += d));
      res.on('end', () => {
        let json;
        try {
          json = JSON.parse(text);
        } catch {
          json = undefined;
        }
        resolve({ status: res.statusCode, text, json, headers: res.headers });
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

export const postEvent = (url, body, raw) => request(new URL('event', url), { method: 'POST', body, raw });

/** 占住一個 port（0 是隨便一個，號碼在 .port），回傳關閉函式；port 已被占用時回傳 null。 */
export function occupy(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.once('error', () => resolve(null));
    s.listen(port, host, () => resolve(Object.assign(() => new Promise((r) => s.close(r)), { port: s.address().port })));
  });
}
