// 網頁權杖：cookie 不分 port，同一台電腦別的 port 收得到；只有 cookie 改不了東西，也看不到老師設定。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import { chromium } from 'playwright';
import { tempDir } from '../helpers.mjs';
import { closeBrowser, enterWith, raw, startHome, TOKEN_KEY, withHome } from '../home-helpers.mjs';
import { COMMAND_TEACHER, until } from '../fake-teacher.mjs';

after(closeBrowser);

/** 在首頁換介面語言（會改存檔的請求），確定 server 收下了；status 給 401 是確定沒收。 */
async function pick(page, language, status = 200) {
  const saved = page.waitForResponse((r) => r.url().endsWith('/api/preferences') && r.request().method() === 'PUT');
  await page.getByRole('button', { name: language, exact: true }).click();
  assert.equal((await saved).status(), status, language);
}

const HEADER = 'x-whiteboard-page';

test('只有 cookie 沒有網頁權杖：加來源、測試來源、開課、刪課都 401，什麼都沒發生；讀課程照舊', () => withHome({}, async (home) => {
  const other = await startHome();
  try {
    const dir = tempDir('wb-program-');
    const ran = path.join(dir, 'ran');
    const program = path.join(dir, 'teacher.sh');
    fs.writeFileSync(program, COMMAND_TEACHER.replace('prompt=$(cat)', `prompt=$(cat)\necho x >> '${ran}'`), { mode: 0o755 });
    const command = { kind: 'command', name: '我的老師', command: { file: program, args: [], folders: [dir] } };
    const id = await home.start('留著的課');
    await home.whenStatus(id, 'ready');
    const mine = (await home.api('POST', '/api/teachers', command)).json;
    const lesson = `/api/lessons/${id}`;
    const settings = path.join(home.h.home, 'teachers.json');
    const read = async () =>
      [fs.readFileSync(settings, 'utf8'), fs.readdirSync(path.join(home.h.home, 'lessons')), (await home.api('GET', '/api/lessons')).json,
        (await home.api('GET', '/api/preferences')).json, fs.readFileSync(path.join(home.lessonDir(id), 'events.jsonl'), 'utf8')];
    const before = await read();
    const calls = home.teacher.calls.length;

    const signature = home.cookie().split('.')[1];
    const wrong = [undefined, '', 'x', signature, home.cookie(), other.token(),
      `${home.token().slice(0, -1)}${home.token().endsWith('0') ? '1' : '0'}`];
    const asks = [
      ['POST', '/api/teachers', { ...command, name: '別人加的' }], ['POST', `/api/teachers/${mine.id}/test`, {}],
        ['PUT', `/api/teachers/${mine.id}`, command], ['DELETE', `/api/teachers/${mine.id}`],
      ['PUT', '/api/teachers/default', { id: mine.id }], ['GET', '/api/teachers'], ['GET', '/api/teachers?x=1'],
        ['GET', '/api/teachers/claude/models'], ['HEAD', '/api/teachers'],
      ['POST', '/api/lessons', { topic: '偷開的課', mode: 'topic' }], ['DELETE', lesson], ['PATCH', lesson, { title: '改掉' }],
        ['POST', `${lesson}/events`, { name: 'lesson_ended' }], ['POST', `${lesson}/takeover`, {}],
      ['PUT', '/api/preferences', { tutor: 'fixer' }], ['POST', '/api/tutors', { formId: 'x', name: '別人', how: '慢慢講', color: '#000000' }],
        ['POST', '/api/materials', { kind: 'text' }],
    ];
    for (const token of wrong) {
      for (const [method, target, body] of asks) {
        const res = await raw(home.base, target,
          { method, body, headers: { cookie: home.cookie(), ...(token === undefined ? {} : { [HEADER]: token }) } });
        assert.equal(res.status, 401, `${method} ${target} ${token}`);
        if (method === 'HEAD') continue;
        assert.equal(res.json.error.code, 'no_entry');
        assert.match(res.json.error.message, /執行 npm start/);
        assert.equal(res.text.includes(home.token()), false, '錯誤訊息裡沒有權杖');
      }
    }
    assert.equal((await raw(home.base, '/api/teachers', { headers: { [HEADER]: home.token() } })).status, 401, '只有權杖沒有 cookie 也不行');
    await new Promise((r) => setTimeout(r, 300));
    assert.deepEqual(await read(), before);
    assert.equal(home.teacher.calls.length, calls);
    assert.equal(fs.existsSync(ran), false, '自己填的指令沒有被執行');

    const headers = { cookie: home.cookie() };
    for (const target of ['/', '/api/lessons', lesson, '/api/preferences']) assert.equal((await raw(home.base, target, { headers })).status,
      200, `只有 cookie 讀得到 ${target}`);
    assert.equal((await home.api('POST', `/api/teachers/${mine.id}/test`, {})).status, 200, '兩個都有就照常');
  } finally {
    await other.close();
  }
}));

test('代碼有效時才給網頁權杖，對應那個瀏覽器的 cookie；cookie 與終端機的輸出裡都沒有', () => withHome({}, async (home) => {
  assert.match(home.token(), /^[0-9a-f]{64}$/);
  const works = async (cookie, token) => (await raw(home.base, '/api/teachers', { headers: { cookie, [HEADER]: token } })).status;
  const [auto] = await until(() => home.run.opened().length && home.run.opened(), '瀏覽器被打開');
  const again = await enterWith(auto, home.cookie());
  assert.deepEqual(again, { cookie: null, token: home.token() }, '原本就有 cookie：不換，權杖還是同一個');
  assert.deepEqual(await enterWith(auto, home.cookie()), { cookie: null, token: null }, '用過的代碼照舊放行，不給權杖');
  const used = await raw(home.base, auto, { headers: { cookie: home.cookie() } });
  assert.deepEqual([used.status, used.headers.location], [302, '/']);

  const old = home.token();
  await home.restart();
  assert.equal(await works(home.cookie(), old), 401, '重開之後舊的權杖失效：關著的時候別的程式可能占過這個 port');
  assert.equal((await raw(home.base, '/api/lessons', { headers: { cookie: home.cookie() } })).status, 200, '看課不受影響');
  assert.equal(await works(home.cookie(), home.token()), 200, '同一個 cookie 拿新的代碼換到新的');
  const second = await enterWith(await home.run.printed());
  assert.notEqual(second.token, home.token());
  assert.equal(await works(second.cookie, second.token), 200);
  assert.equal(await works(second.cookie, home.token()), 401, '別的瀏覽器的權杖不能用');
  for (const secret of [old, home.token(), second.token]) for (
    const text of [home.cookie(), second.cookie, home.run.output(), ...home.run.opened()]) assert.equal(text.includes(secret), false);
}));

test('打開終端機的網址：權杖不留在網址列也不在 cookie 裡；重新整理、第二個分頁都能改設定；重開 server 之後要從新的網址進來，舊分頁跟著恢復', () => withHome({}, async (home) => {
  await home.restart();
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ locale: 'zh-TW' });
    const page = await context.newPage();
    await page.goto(await home.run.printed());
    await page.getByRole('heading', { name: '今天想弄懂什麼？' }).waitFor();
    assert.equal(page.url(), home.base, '網址列只剩首頁');
    const token = await page.evaluate((key) => localStorage.getItem(key), TOKEN_KEY);
    assert.match(token, /^[0-9a-f]{64}$/);
    assert.equal(JSON.stringify(await context.cookies()).includes(token), false);
    assert.equal(await page.getByText('讀不到老師來源').count(), 0);
    await pick(page, 'English');
    await page.reload();
    await pick(page, '中文');
    const other = await context.newPage();
    await other.goto(home.base);
    await pick(other, 'English');
    await home.restart();
    await pick(page, '中文', 401);
    const again = await context.newPage();
    await again.goto(await home.run.printed());
    await again.getByRole('heading', { name: 'What do you want to understand today?' }).waitFor();
    await pick(page, '中文');
    await pick(other, 'English');
  } finally {
    await browser.close();
  }
}));

test('進門那一頁：不快取、不能被嵌入、只執行自己那一段；權杖不在網址、cookie、終端機輸出裡', () => withHome({}, async (home) => {
  const [auto] = await until(() => home.run.opened().length && home.run.opened(), '瀏覽器被打開');
  const res = await raw(home.base, auto);
  const [, token] = /"([0-9a-f]{64})"/.exec(res.text) ?? [];
  assert.ok(token);
  assert.deepEqual([res.status, res.headers.location, res.headers['cache-control'], res.headers['referrer-policy']],
    [200, undefined, 'no-store', 'no-referrer']);
  const csp = res.headers['content-security-policy'];
  assert.match(csp, /default-src 'none'/);
  assert.match(csp, /frame-ancestors 'none'/);
  const [, nonce] = /script-src 'nonce-([0-9a-f]{32})'(?:;|$)/.exec(csp) ?? [];
  assert.deepEqual([...res.text.matchAll(/<script([^>]*)>/g)].map((m) => m[1]), [` nonce="${nonce}"`]);
  for (const text of [auto, JSON.stringify(res.headers), home.run.output()]) assert.equal(text.includes(token), false);
}));

test('別的網站導到帶假權杖片段的網址：localStorage 的權杖不變，功能照常', () => withHome({}, async (home) => {
  const page = await home.page('/');
  for (const target of [`/#${'a'.repeat(64)}`, `/?x=1#${'b'.repeat(64)}`]) {
    await page.goto(new URL(target, home.base).href);
    await page.reload();
    await page.getByRole('heading', { name: '今天想弄懂什麼？' }).waitFor();
    assert.equal(await page.evaluate((key) => localStorage.getItem(key), TOKEN_KEY), home.token());
  }
  await pick(page, 'English');
}));

test('首頁沒有權杖而讀不到老師來源：說明要再執行一次 npm start，中英文都有', () => withHome({}, async (home) => {
  for (const [locale, text] of [['zh-TW', '這個分頁的通行證失效了，請在終端機再執行一次 npm start。'],
    ['en-US', 'This tab is no longer signed in. Run npm start in the terminal again.']]) {
    const page = await home.page('/', { locale });
    await page.evaluate((key) => localStorage.removeItem(key), TOKEN_KEY);
    await page.reload();
    await page.getByRole('alert').filter({ hasText: text }).waitFor();
    assert.equal(await page.getByText(/讀不到老師來源|Can’t load the AI sources/).count(), 0);
  }
}));

test('瀏覽器不給存 localStorage：進門那一頁用中英文說明要允許存資料，不會跳走', () => withHome({}, async (home) => {
  await home.restart();
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ locale: 'zh-TW' });
    await context.addInitScript(() => {
      Storage.prototype.setItem = () => { throw new DOMException('不給用', 'SecurityError'); };
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e));
    await page.goto(await home.run.printed());
    await page.getByText('請在瀏覽器設定允許這個網址存資料').waitFor();
    await page.getByText('Allow this address to store data').waitFor();
    assert.equal(new URL(page.url()).pathname, '/enter');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}));
