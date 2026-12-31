// 首頁測試共用：假老師、開首頁 server、用 cookie 與網頁權杖送請求、收推送、開瀏覽器。
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { chromium } from 'playwright';
import { lockStatus } from '../server/teacher/lock/index.ts';
import { choices, makeHome, skillDir, say, tempDir, VALID_BLUEPRINT, write } from './helpers.mjs';

export const entry = path.join(skillDir, 'bin', 'home.cjs');
/** 網頁把權杖存在 localStorage 的這個名字底下。 */
export const TOKEN_KEY = 'whiteboard-tutor:page-token';
/** 等到條件成立並回傳它的值；逾時丟錯。 */
export async function until(fn, what = '條件', timeout = 15_000) {
  const deadline = Date.now() + timeout;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > deadline) throw new Error(`等不到：${what}`);
    await new Promise((r) => setTimeout(r, 30));
  }
}
/** 一道閘門：老師停在 wait()，測試呼叫 open() 才繼續。 */
export function gate() {
  let open;
  const opened = new Promise((r) => (open = r));
  return { open, wait: () => opened };
}

const lines = (cmds) => cmds.map((c) => `${JSON.stringify(c)}\n`).join('');
/** 一個普通的回合：一句話、一塊板書、選項。 */
export const plainTurn = (n) => [say(`第 ${n} 回合開始`), write(`t${n}`, `<p>第 ${n} 塊板書</p>`, 'board', '白板'), choices()];

/** 這次呼叫要老師做的事，不含前面的規則與課堂紀錄。 */
export const asked = (call) => {
  const at = call.prompt.lastIndexOf('【工作：');
  assert.ok(at >= 0, '內容裡有寫這次的工作');
  return call.prompt.slice(at);
};

/** 從收到的內容看是哪一步：check、plan、turn、final、fix、revise_plan、voice。 */
function stepOf(prompt) {
  const name = [...prompt.matchAll(/【工作：([^】]+)】/g)].at(-1)?.[1];
  return { 格式測試: 'check', 工具測試: 'check', 看圖測試: 'check', 寫教案: 'plan', 補教案: 'revise_plan', 重寫一條: 'fix', 寫下一回合: 'turn', 寫收尾回合: 'final', 試講: 'voice' }[name];
}

/** 三家回答模型清單的樣子。模型都是虛構的。 */
export const MODEL_LISTS = {
  claude: `${JSON.stringify({ type: 'control_response', response: { subtype: 'success', request_id: 'models', response: { models: [
    { value: 'default', resolvedModel: 'claude-big', displayName: 'Default' },
    { value: 'big', resolvedModel: 'claude-big', displayName: 'Big', supportedEffortLevels: ['low', 'medium', 'high'] },
    { value: 'small', resolvedModel: 'claude-small', displayName: 'Small', supportedEffortLevels: ['low'] },
    { value: 'plain', resolvedModel: 'claude-plain', displayName: 'Plain' },
  ] } } })}\n`,
  codex: `${JSON.stringify({ models: [
    { slug: 'code-one', display_name: 'Code One', visibility: 'list', supported_reasoning_levels: [{ effort: 'low' }, { effort: 'high' }] },
    { slug: 'internal', display_name: 'Internal', visibility: 'hide', supported_reasoning_levels: [] },
  ] })}\n`,
  agy: 'gem-low\tGem (Low)\ngem-high\tGem (High)\nsolo\tSolo\n',
};

/**
 * 假老師。handlers 可以給 check、plan、turn、final、fix、revise_plan、voice（試講）、models（問模型清單），沒給的照預設好好回答。
 * agents：電腦上裝了哪幾家（claude、codex、agy）。
 * 每個 handler 收到 call：{agent, step, prompt, images, args, env, say(文字), print(原樣輸出), commands(指令陣列), event(事件紀錄), stderr(文字), exit(結束碼), linger()（server 不在了也不結束）, inside(async 函式, 參數)（在鎖裡執行，函式收到 snoop 與參數、不能用外面的變數，回傳結果）, closed}。
 * calls 是到目前為止的每一次呼叫；closed 是那個程序結束時完成的 Promise。
 */
export async function fakeTeacher(handlers = {}, agents = ['claude']) {
  const calls = [];
  const inside = new Map();
  let turns = 0;
  const defaults = {
    async check(call) {
      if (call.prompt.includes('格式測試')) call.commands([say('歡迎'), write('hello', '<p>1 + 1 = 2</p>', 'test', '測試'), choices()]);
      else call.say(call.prompt.includes('工具測試') ? '讀不到\n' : '看不到\n');
    },
    plan: (call) => call.say(VALID_BLUEPRINT),
    revise_plan: (call) => call.say(VALID_BLUEPRINT),
    turn: (call) => call.commands(plainTurn(++turns)),
    final: (call) => call.commands([say('今天學到這些'), write('summary', '<p>重點整理</p>', 'board')]),
    fix: (call) => call.commands([say('改好了')]),
    voice: (call) => call.say('這件事我慢慢講給你聽。'),
    models: (call) => call.print(MODEL_LISTS[call.agent]),
  };
  const server = http.createServer((req, res) => {
    let body = '';
    req.setEncoding('utf8');
    req.on('data', (d) => (body += d));
    req.on('end', async () => {
      const sent = JSON.parse(body);
      if (req.url === '/inside') {
        res.end();
        inside.get(sent.id)(sent);
        return;
      }
      const content = sent.asksModels ? [{ type: 'text', text: '' }] : sent.agent === 'codex' ? [{ type: 'text', text: sent.stdin }] : JSON.parse(sent.stdin).message.content;
      const prompt = content.find((c) => c.type === 'text').text;
      const act = (o) => res.write(`${JSON.stringify(o)}\n`);
      const call = {
        ...sent, prompt, step: sent.asksModels ? 'models' : stepOf(prompt), images: [...content.filter((c) => c.type === 'image').map((c) => c.source), ...sent.pictures.map((data) => ({ data }))],
        say: (text) => act({ text }), print: (print) => act({ print }), commands: (cmds) => act({ text: lines(cmds) }), event: (event) => act({ event }), stderr: (stderr) => act({ stderr }), exit: (exit) => act({ exit }), linger: () => act({ linger: true }),
        closed: new Promise((r) => res.on('close', r)),
        async inside(fn, arg) {
          const id = inside.size;
          const answer = new Promise((r) => inside.set(id, r));
          act({ inside: { id, source: String(fn), arg } });
          const got = await Promise.race([answer, call.closed.then(() => ({ error: '假老師還沒回報就結束了' }))]);
          if (got.error) throw new Error(`在鎖裡執行時出錯：${got.error}`);
          return got.value;
        },
      };
      calls.push(call);
      try {
        await (handlers[call.step] ?? defaults[call.step])(call);
      } finally {
        res.end();
      }
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const dir = tempDir('wb-agent-');
  const source = ['snoop.mjs', 'fake-agent.mjs'].map((f) => fs.readFileSync(path.join(skillDir, 'test', f), 'utf8')).join('\n');
  for (const agent of agents) {
    // 沒有副檔名的程式要靠旁邊的 package.json 才會當成 ES module，但鎖裡讀不到；改用 .mjs 連結
    const file = path.join(dir, agent);
    fs.writeFileSync(`${file}.mjs`, `#!${process.execPath}\n${source}`, { mode: 0o755 });
    fs.symlinkSync(`${file}.mjs`, file);
  }
  const teacherProcesses = () => execFileSync('/bin/ps', ['-axo', 'pid=,ppid=,args='], { encoding: 'utf8', maxBuffer: 1e8 }).split('\n').filter((l) => l.includes(`${dir}/`)).map((l) => {
    const [pid, parent] = l.trim().split(/\s+/, 2).map(Number);
    return { pid, parent };
  });
  return {
    dir, calls, handlers, defaults,
    of: (step) => calls.filter((c) => c.step === step),
    /** 現在還活著的老師程序，含檔案鎖自己的；從外面查，鎖裡回報的編號在 Linux 上對不起來。 */
    running: () => teacherProcesses().map((p) => p.pid),
    /** 現在有幾位老師在跑：Linux 的檔案鎖會多包幾層程序，同一位只算最外面那個。 */
    runningTeachers: () => {
      const all = teacherProcesses();
      return all.filter((p) => !all.some((other) => other.pid === p.parent)).length;
    },
    env: { WHITEBOARD_TUTOR_PROGRAM_DIRS: dir, WHITEBOARD_TUTOR_TEST_HOSTS: `teacher.test=127.0.0.1:${server.address().port}` },
    close: () => new Promise((r) => {
      server.closeAllConnections();
      server.close(r);
    }),
  };
}

/**
 * 假的相容 OpenAI 模型服務，照步驟好好回答。url 填進「模型 API」來源；requests、models、headers 是每次收到的內容、模型名稱、標頭。
 */
export async function fakeModel() {
  const [requests, models, headers] = [[], [], []];
  const answers = { plan: VALID_BLUEPRINT, turn: lines(plainTurn(1)), final: lines([say('今天學到這些')]) };
  const server = http.createServer((req, res) => {
    let body = '';
    req.setEncoding('utf8');
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      const sent = JSON.parse(body);
      const prompt = JSON.stringify(sent.messages);
      requests.push(prompt);
      models.push(sent.model);
      headers.push(req.headers);
      if (service.refuse) {
        res.writeHead(service.refuse.status, { 'content-type': 'text/plain' });
        res.end(service.refuse.body);
        return;
      }
      const step = stepOf(prompt);
      const text = answers[step] ?? (prompt.includes('格式測試') ? lines([say('歡迎'), write('hello', '<p>1 + 1 = 2</p>', 'test', '測試'), choices()]) : '看不到');
      const chunk = (delta, reason = null) => res.write(`data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 0, model: 'fake', choices: [{ index: 0, delta, finish_reason: reason }] })}\n\n`);
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      chunk({ role: 'assistant', content: text });
      chunk({}, 'stop');
      res.end('data: [DONE]\n\n');
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const service = { /** 給 {status, body} 就一律這樣拒絕。 */ refuse: null, requests, models, headers, url: `http://127.0.0.1:${server.address().port}/v1`, close: () => new Promise((r) => { server.closeAllConnections(); server.close(r); }) };
  return service;
}

/** 讀出測試圖片裡的四位數字：每個字是七段，看每一段的中間有沒有塗黑。 */
export async function digitsIn(base64) {
  const canvas = createCanvas(320, 160);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(await loadImage(Buffer.from(base64, 'base64')), 0, 0);
  const middle = { a: [23, 4], b: [41, 23], c: [41, 65], d: [23, 83], e: [4, 65], f: [4, 23], g: [23, 44] };
  const digits = ['abcdef', 'bc', 'abdeg', 'abcdg', 'bcfg', 'acdfg', 'acdefg', 'abc', 'abcdefg', 'abcdfg'];
  return [0, 1, 2, 3].map((n) => digits.indexOf(Object.keys(middle).filter((s) => ctx.getImageData(28 + n * 70 + middle[s][0], 36 + middle[s][1], 1, 1).data[0] < 128).join(''))).join('');
}

/** 學習者自己填的指令：一支 shell 程式，好好回答，並把參數指到的每個檔案印在板書上（讀不到的印「讀不到」）。 */
export const COMMAND_TEACHER = `#!/bin/sh
prompt=$(cat)
case "$prompt" in
*【工作：格式測試】*) cat <<'END'
${lines([say('歡迎'), write('hello', '<p>1 + 1 = 2</p>', 'test', '測試'), choices()])}END
;;
*【工作：寫教案】*) cat <<'END'
${VALID_BLUEPRINT}END
;;
*)
echo '{"do":"say","words":"看看讀到什麼"}'
n=0
for file in "$@"; do
n=$((n + 1))
got=$(cat "$file" 2>/dev/null) || got=讀不到
echo '{"do":"note","id":"read-'$n'","board":"board","title":"白板","place":"body","html":"<p>'"$got"'</p>"}'
done
;;
esac
`;

/** 同一支程式，另外把收到的每個參數原樣寫進 file，一個一行、用方括號包起來。 */
export const recordingTeacher = (file) => COMMAND_TEACHER.replace('prompt=$(cat)', `prompt=$(cat)\n: > '${file}'\nfor a in "$@"; do printf '[%s]\\n' "$a" >> '${file}'; done`);

/** 用同一個資料根目錄執行一次 npm start 的程式。h 是 makeHome()；opened 是「瀏覽器」被要求打開的網址。 */
export function launch(h, { env = {}, args = [], program = entry } = {}) {
  const log = path.join(tempDir('wb-browser-'), 'opened');
  const browserProgram = path.join(path.dirname(log), 'browser');
  fs.writeFileSync(browserProgram, `#!/bin/sh\necho "$1" >> '${log}'\n`, { mode: 0o755 });
  // 預設找不到任何老師程式，測試不會用到這台電腦真的 AI
  const child = spawn(process.execPath, [program, ...args], { env: { ...h.env, BROWSER: browserProgram, WHITEBOARD_TUTOR_PROGRAM_DIRS: path.dirname(log), ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  child.stdout.on('data', (d) => (out += d));
  child.stderr.on('data', (d) => (out += d));
  const exited = new Promise((r) => child.on('close', (code) => r(code)));
  return {
    child, exited,
    output: () => out,
    opened: () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n').filter(Boolean) : []),
    /** 等到印出網址。 */
    printed: () => until(async () => {
      if (child.exitCode !== null && !/http:\S+/.test(out)) throw new Error(`沒有印出網址就結束了：${out}`);
      return /http:\/\/127\.0\.0\.1:\d+\/enter\?code=\w+/.exec(out)?.[0];
    }, '首頁網址', 60_000),
    async stop(signal = 'SIGTERM') {
      if (child.exitCode === null && child.signalCode === null) child.kill(signal);
      return exited;
    },
  };
}

/** 不經過 fetch：要能自己填 Host、Origin。不重用連線：server 正忙時，閒置的連線可能在請求送到的同時被關掉（ECONNRESET）。 */
export function raw(base, target, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(new URL(target, base), { method, agent: false, headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers } }, (res) => {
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
        resolve({ status: res.statusCode, headers: res.headers, text, json });
      });
    });
    req.on('error', reject);
    req.end(body === undefined ? undefined : JSON.stringify(body));
  });
}

/** 用掉一個代碼，回傳瀏覽器會存下的 cookie，與那一頁會存進 localStorage 的權杖；沒有就是 null。cookie 給的是原本就有的。 */
export async function enterWith(url, cookie) {
  const { headers, text } = await raw(url, url, { headers: cookie ? { cookie } : {} });
  return { cookie: headers['set-cookie']?.[0].split(';')[0] ?? null, token: /"([0-9a-f]{64})"/.exec(text)?.[1] ?? null };
}
/** 用掉一個代碼，只要 cookie。 */
export const enter = async (url) => (await enterWith(url)).cookie;

let browserPromise;
export async function closeBrowser() {
  if (browserPromise) await (await browserPromise).close();
  browserPromise = undefined;
}

/**
 * 開好首頁 server，後面接假老師。hosts：代表外部網站的 {網域: 本機 port}。回傳的東西：
 * - api(method, path, body)：帶著 cookie 與網頁權杖的請求；headers() 是那兩個標頭
 * - start(主題, 其他欄位)：開一堂課，回傳課程 id；lesson(id)：現在的 LessonView
 * - page(path)：新的瀏覽器環境，已經進門；locale 是瀏覽器的語言；fast 讓白板幾乎立刻播完
 * - restart()：關掉再用同一個 port 開起來。跟真的一樣，自動打開的新分頁會換到新的網頁權杖，開著的分頁跟著拿到
 */
export async function startHome({ teacher: handlers, agents, hosts = {}, times, env = {}, h = makeHome(), program } = {}) {
  const teacher = await fakeTeacher(handlers, agents);
  const outside = Object.entries(hosts).map(([name, port]) => `,${name}=127.0.0.1:${port}`).join('');
  const all = { ...teacher.env, WHITEBOARD_TUTOR_TEST_HOSTS: teacher.env.WHITEBOARD_TUTOR_TEST_HOSTS + outside, ...(times ? { WHITEBOARD_TUTOR_TIMES: times } : {}), ...env };
  let run = launch(h, { env: all, args: ['--port', String(await freePort())], program });
  let url = await run.printed();
  const base = new URL('/', url).href;
  let { cookie, token } = await enterWith(url);
  const headers = () => ({ cookie, 'x-whiteboard-page': token ?? '' });
  const contexts = [];
  const api = (method, target, body) => raw(base, target, { method, body, headers: headers() });
  const home = {
    h, teacher, base, api, contexts,
    get run() { return run; },
    cookie: () => cookie,
    token: () => token,
    headers,
    lessonDir: (id) => path.join(h.home, 'lessons', id),
    async start(topic, more = {}) {
      const res = await api('POST', '/api/lessons', { topic, mode: 'topic', ...more });
      if (res.status !== 201) throw new Error(`開課失敗：${res.status} ${res.text}`);
      return res.json.id;
    },
    lesson: async (id) => (await api('GET', `/api/lessons/${id}`)).json.lesson,
    whenStatus: (id, status, timeout) => until(async () => {
      const l = await home.lesson(id);
      return l.status === status && l;
    }, `課程狀態 ${status}`, timeout),
    async page(target = '/', { fast = true, width = 1400, height = 900, locale = 'zh-TW' } = {}) {
      browserPromise ??= chromium.launch();
      const context = await (await browserPromise).newContext({ viewport: { width, height }, locale, storageState: { cookies: [], origins: [{ origin: new URL(base).origin, localStorage: [{ name: TOKEN_KEY, value: token ?? '' }] }] } });
      contexts.push(context);
      context.setDefaultTimeout(15_000); // 跟 until 一樣久
      const [name, value] = cookie.split('=');
      await context.addCookies([{ name, value, url: base }]);
      const page = await context.newPage();
      page.errors = [];
      page.on('pageerror', (e) => page.errors.push(e));
      if (fast) target += `${target.includes('?') ? '&' : '?'}cps=1000&wcps=1000`;
      await page.goto(new URL(target, base).href);
      return page;
    },
    /** whileDown：關掉之後、開起來之前做的事。 */
    async restart(signal, whileDown = () => {}) {
      await run.stop(signal);
      await whileDown();
      run = launch(h, { env: all, args: ['--port', new URL(base).port], program });
      url = await run.printed();
      // 印出來的那個代碼留給測試用
      const [opened] = await until(() => run.opened().length && run.opened(), '瀏覽器被打開');
      ({ token } = await enterWith(opened, cookie));
      for (const page of contexts.flatMap((c) => c.pages())) if (page.url().startsWith(base)) await page.evaluate(([name, value]) => localStorage.setItem(name, value), [TOKEN_KEY, token]);
    },
    async close() {
      for (const c of contexts) await c.close();
      await run.stop();
      await teacher.close();
    },
  };
  return home;
}

const lock = await lockStatus();
/** 靠檔案鎖的測試。沒有檔案鎖就沒有東西可以測：明確略過，不算通過。 */
export const contract = (name, fn) => test(name, { skip: lock.ok ? false : `這台電腦沒有可用的檔案鎖，沒有驗證檔案契約：${lock.reason}` }, fn);

/** 開首頁跑一段測試，結束時確定頁面沒有出錯並關掉。 */
export const withHome = async (options, fn) => {
  const home = await startHome(options);
  try {
    await fn(home);
    for (const c of home.contexts) for (const p of c.pages()) assert.deepEqual(p.errors ?? [], [], '頁面沒有出錯');
  } finally {
    await home.close();
  }
};

/**
 * 一台假的電腦：user 是家目錄，root 是課程資料根目錄（跟真的一樣在家目錄裡），h 給 startHome 用。
 * plant(家目錄裡的位置, 內容) 放一個檔案並回傳完整路徑。
 */
export function fakeComputer() {
  const user = tempDir('wb-user-');
  const root = path.join(user, '.whiteboard-tutor');
  const { env } = makeHome();
  return {
    user, root, h: { home: root, env: { ...env, HOME: user, WHITEBOARD_TUTOR_HOME: root } },
    plant(name, content = `假的私人內容 ${name}\n`) {
      const file = path.join(user, name);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, content);
      return file;
    },
  };
}

/** 開一堂課，備課與第一回合都先在鎖裡執行 fn 再照常回答；回傳 {plan, turn}，各是 fn 的結果。 */
export async function inBoth(home, fn, arg) {
  const got = {};
  for (const step of ['plan', 'turn']) {
    home.teacher.handlers[step] = async (call) => {
      got[step] = call.inside(fn, arg).then((value) => ({ value }), (error) => ({ error }));
      await got[step];
      await home.teacher.defaults[step](call);
    };
  }
  const id = await home.start('偷讀的老師');
  await home.whenStatus(id, 'ready', 60_000);
  for (const step of ['plan', 'turn']) {
    const { value, error } = await got[step];
    if (error) throw error;
    got[step] = value;
    delete home.teacher.handlers[step];
  }
  return got;
}

/** 收一堂課的推送。updates 是收到的每一件事；close() 斷線。 */
export function openUpdates(home, id, from = 0) {
  const updates = [];
  const req = http.get(new URL(`/api/lessons/${id}/stream?from=${from}`, home.base), { headers: { cookie: home.cookie() } }, (res) => {
    let buffer = '';
    res.setEncoding('utf8');
    res.on('data', (d) => {
      buffer += d;
      const blocks = buffer.split('\n\n');
      buffer = blocks.pop();
      for (const b of blocks) {
        const data = b.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5)).join('\n');
        if (data) updates.push(JSON.parse(data));
      }
    });
  });
  req.on('error', () => {});
  return { updates, close: () => req.destroy() };
}

export function freePort() {
  return new Promise((resolve) => {
    const s = http.createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

/** 附好一份教材，回傳它的 id；形狀跟附檔案時存下的一樣。 */
export function attach(home, { kind, name, text = '', url }) {
  const id = crypto.randomUUID();
  const dir = path.join(home.h.home, 'materials', id);
  fs.mkdirSync(dir, { recursive: true });
  const images = kind === 'images' ? [createCanvas(20, 20).toBuffer('image/png')] : [];
  if (text) fs.writeFileSync(path.join(dir, 'text.txt'), text);
  images.forEach((data, i) => fs.writeFileSync(path.join(dir, `${i + 1}.png`), data));
  fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify({ id, kind, name, ...(url ? { url } : {}), chars: text.length, images: images.length, at: new Date().toISOString(), files: images.map((_, i) => ({ file: `${i + 1}.png`, mimeType: 'image/png' })) }));
  return id;
}
/** 讓這幾家看得懂圖，其他的看不懂。 */
export const sees = (home, agents) => {
  home.teacher.handlers.check = async (call) => (call.images.length && agents.includes(call.agent) ? call.say(await digitsIn(call.images[0].data)) : home.teacher.defaults.check(call));
};
/** 加一個相容 OpenAI 的來源；不能看圖也不能上網查。 */
export const addModel = async (home, service, more = {}) => (await home.api('POST', '/api/teachers', { kind: 'api', name: '本機模型', model: 'local', api: { provider: 'compatible', baseUrl: service.url }, ...more })).json;
/** 跟 withHome 一樣，另外開一個假的模型服務。 */
export const withModel = async (options, fn) => {
  const service = await fakeModel();
  try {
    await withHome(options, (home) => fn(home, service));
  } finally {
    await service.close();
  }
};

// ---- 模型選單：首頁與上課頁共用 ----
const MODEL_LABEL = /^換(這堂課的)? AI 模型$/;
/** 寫著現在用哪個模型的按鈕；它貼著的選單。 */
export const modelButton = (page) => page.getByTitle(MODEL_LABEL);
export const modelMenu = (page) => page.getByRole('dialog', { name: MODEL_LABEL });
/** 選單左邊的一家、右邊的一個模型。 */
export const sourceTab = (page, name) => modelMenu(page).getByRole('group', { name: '哪一家' }).getByRole('button', { name });
export const modelRow = (page, name) => modelMenu(page).getByRole('group', { name: '模型', exact: true }).getByRole('button', { name });
export const levelSlider = (page) => modelMenu(page).getByRole('slider', { name: '思考強度' });
/** 打開選單（已經開著就不按），選這一家的這個模型。 */
export async function pickModel(page, source, model) {
  if (!await modelMenu(page).count()) await modelButton(page).click();
  await sourceTab(page, source).click();
  await modelRow(page, model).click();
}
/** 從選單的設定鈕打開老師設定。 */
export async function openSettings(page) {
  await modelButton(page).click();
  await modelMenu(page).getByRole('button', { name: /^老師設定/ }).click();
  const dialog = page.getByRole('dialog', { name: '老師用什麼跑？', exact: true });
  await dialog.waitFor();
  return dialog;
}

/** 一份 PDF，一項一頁：文字（只能是英文）寫成那一頁的字，null 是掃描的，只有一塊圖形沒有字。extra 加在檔尾的字典裡。 */
export function pdf(pages, extra = '') {
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ')}] >>`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  pages.forEach((text, i) => {
    const content = text === null ? '0 0 1 rg 20 20 100 100 re f' : `BT /F1 18 Tf 20 100 Td (${text}) Tj ET`;
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 200] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  });
  let out = '%PDF-1.4\n';
  const at = objects.map((o, i) => {
    const start = out.length;
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
    return start;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R ${extra} >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}
/** 要密碼才打得開的 PDF；密碼的摘要是隨便填的，任何密碼都不對。 */
export const encryptedPdf = () => pdf(['secret'], `/ID [<${'00'.repeat(16)}> <${'00'.repeat(16)}>] /Encrypt << /Filter /Standard /V 1 /R 2 /P -4 /O <${'11'.repeat(32)}> /U <${'22'.repeat(32)}> >>`);
