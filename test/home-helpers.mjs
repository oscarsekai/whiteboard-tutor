// 首頁測試共用：開首頁 server、用 cookie 與網頁權杖送請求、收推送、開瀏覽器。
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
import { createCanvas } from '@napi-rs/canvas';
import { chromium } from 'playwright';
import { lockStatus } from '../server/teacher/lock/index.ts';
import { makeHome, skillDir, tempDir, until } from './helpers.mjs';
import { fakeTeacher } from './fake-teacher.mjs';
import { fakeModel } from './fake-model.mjs';

export const entry = path.join(skillDir, 'bin', 'home.cjs');
/** 網頁把權杖存在 localStorage 的這個名字底下。 */
export const TOKEN_KEY = 'whiteboard-tutor:page-token';

/** 用同一個資料根目錄執行一次 npm start 的程式。h 是 makeHome()；opened 是「瀏覽器」被要求打開的網址。 */
export function launch(h, { env = {}, args = [], program = entry } = {}) {
  const log = path.join(tempDir('wb-browser-'), 'opened');
  const browserProgram = path.join(path.dirname(log), 'browser');
  fs.writeFileSync(browserProgram, `#!/bin/sh\necho "$1" >> '${log}'\n`, { mode: 0o755 });
  // 預設找不到任何老師程式，測試不會用到這台電腦真的 AI
  const child = spawn(process.execPath, [program, ...args], {
    env: { ...h.env, BROWSER: browserProgram, WHITEBOARD_TUTOR_PROGRAM_DIRS: path.dirname(log), ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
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

/**
 * 不經過 fetch：要能自己填 Host、Origin。每次都開新的連線：server 正忙時，閒置的連線可能在請求送到的同時被關掉（ECONNRESET）。
 * 但標頭要跟瀏覽器一樣寫 keep-alive：寫 close 的話，server 拒絕太大的檔之後不等它送完就關線，這邊收不到原因（EPIPE）。
 */
export function raw(base, target, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      new URL(target, base),
      {
        method, agent: false,
        headers: { connection: 'keep-alive', ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
      },
      (res) => {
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
  const all = {
    ...teacher.env,
    WHITEBOARD_TUTOR_TEST_HOSTS: teacher.env.WHITEBOARD_TUTOR_TEST_HOSTS + outside,
    ...(times ? { WHITEBOARD_TUTOR_TIMES: times } : {}),
    ...env,
  };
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
    /** 等課程變成這個狀態。等不到時說出停在哪裡：現在的狀態，老師叫過哪幾次、還在跑的是哪一次、等的時候電腦停頓過多久。 */
    async whenStatus(id, status, timeout) {
      let [lesson, last, stall] = [null, Date.now(), 0];
      return until(async () => {
        lesson = await home.lesson(id);
        [last, stall] = [Date.now(), Math.max(stall, Date.now() - last)];
        return lesson.status === status && lesson;
      }, `課程狀態 ${status}`, timeout).catch((e) => {
        const calls = teacher.calls.map((c) => `${c.step}${c.done ? '' : '（還在跑）'}`).join('、') || '沒有';
        const now = JSON.stringify({ status: lesson?.status, error: lesson?.error });
        throw new Error(`${e.message}；現在 ${now}；叫過老師：${calls}；兩次查詢最多隔 ${stall} 毫秒`, { cause: e });
      });
    },
    async page(target = '/', { fast = true, width = 1400, height = 900, locale = 'zh-TW' } = {}) {
      browserPromise ??= chromium.launch();
      const context = await (
        await browserPromise
      ).newContext({
        viewport: { width, height },
        locale,
        storageState: { cookies: [], origins: [{ origin: new URL(base).origin, localStorage: [{ name: TOKEN_KEY, value: token ?? '' }] }] },
      });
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
      for (const page of contexts.flatMap((c) => c.pages()))
        if (page.url().startsWith(base)) await page.evaluate(([name, value]) => localStorage.setItem(name, value), [TOKEN_KEY, token]);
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
  fs.writeFileSync(
    path.join(dir, 'meta.json'),
    JSON.stringify({
      id,
      kind,
      name,
      ...(url ? { url } : {}),
      chars: text.length,
      images: images.length,
      at: new Date().toISOString(),
      files: images.map((_, i) => ({ file: `${i + 1}.png`, mimeType: 'image/png' })),
    }),
  );
  return id;
}
/** 跟 withHome 一樣，另外開一個假的模型服務。 */
export const withModel = async (options, fn) => {
  const service = await fakeModel();
  try {
    await withHome(options, (home) => fn(home, service));
  } finally {
    await service.close();
  }
};
