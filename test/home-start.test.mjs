// 啟動與進門：T1–T6。
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { after, test } from 'node:test';
import { chromium } from 'playwright';
import { processStart } from '../server/teacher/processes.ts';
import { makeHome, skillDir, tempDir } from './helpers.mjs';
import { closeBrowser, enter, entry, freePort, launch, raw, startHome, until } from './home-helpers.mjs';
import { DEFAULT_PORT, occupy, withDefaultPort } from './server-helpers.mjs';

after(closeBrowser);

/** 終端機印出的內容裡，中文那一行的下一行就是同一件事的英文。 */
function assertBoth(output, zh, en) {
  const lines = output.split('\n');
  const at = lines.findIndex((l) => zh.test(l));
  assert.ok(at >= 0, `有中文 ${zh}：${output}`);
  assert.match(lines[at + 1] ?? '', en);
}

/** 像剛下載的專案：只有版本控制裡的檔案，沒有建置過的前端；套件用這裡裝好的，installed 是 false 時像還沒跑過 npm install。 */
function freshCopy({ installed = true } = {}) {
  const dir = tempDir('wb-fresh-');
  const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard'], { cwd: skillDir, encoding: 'utf8' }).split('\n').filter((f) => f && fs.existsSync(path.join(skillDir, f)));
  for (const f of files) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.copyFileSync(path.join(skillDir, f), path.join(dir, f));
  }
  if (installed) fs.symlinkSync(path.join(skillDir, 'node_modules'), path.join(dir, 'node_modules'));
  return dir;
}

test('T1、T3 第一次啟動自動打開首頁，印出的網址在另一個瀏覽器也打得開；再執行一次打開同一個，舊版會提醒', async () => {
  const project = freshCopy();
  const abandoned = path.join(project, 'web', 'dist', '.building-999999'); // 上次建置到一半被關掉
  fs.mkdirSync(abandoned, { recursive: true });
  const h = makeHome();
  const env = { WHITEBOARD_TUTOR_PROGRAM_DIRS: h.home };
  const args = ['--port', String(await freePort())];
  const start = () => launch(h, { env, args, program: path.join(project, 'bin', 'home.cjs') });
  const first = start();
  const browser = await chromium.launch();
  try {
    const printed = await first.printed();
    const [opened] = await until(() => first.opened().length && first.opened(), '瀏覽器被打開');
    assert.notEqual(opened, printed, '兩個網址各用一個代碼');
    await until(() => /Ctrl\+C.*\n.*Ctrl\+C.*\n/.test(first.output()), '啟動的訊息印完');
    assertBoth(first.output(), /^正在準備網頁，第一次會久一點…$/, /^Getting the pages ready\. The first time takes a little longer…$/);
    assertBoth(first.output(), /^白板家教：http:\S+$/, /^Whiteboard Tutor is running at the address above\.$/);
    assertBoth(first.output(), /^這個網址只能用一次；要在別的瀏覽器打開，再執行一次 npm start。$/, /^This address works only once\. To open it in another browser, run npm start again\.$/);
    assertBoth(first.output(), /^要關掉時在這裡按 Ctrl\+C。$/, /^To stop it, press Ctrl\+C here\.$/);
    assert.equal(fs.existsSync(abandoned), false, '清掉中斷的建置');
    for (const url of [opened, printed]) {
      const page = await (await browser.newContext({ locale: 'zh-TW' })).newPage();
      await page.goto(url);
      await page.getByRole('heading', { name: '今天想弄懂什麼？' }).waitFor();
      assert.equal(new URL(page.url()).search, '', '代碼不留在網址列');
    }

    const again = start();
    assert.equal(await again.exited, 0);
    assert.doesNotMatch(again.output(), /舊版|older version/);
    assertBoth(again.output(), /^首頁已經在跑了，直接打開。$/, /^The home page is already running\. Opening it now\.$/);
    const [reopened] = await until(() => again.opened().length && again.opened(), '再打開一次');
    assert.equal(new URL(reopened).host, new URL(printed).host);
    assert.equal((await raw(reopened, reopened)).status, 200);
    assert.equal((await raw(again.output().match(/http:\S+/)[0], again.output().match(/http:\S+/)[0])).status, 200);
    assert.equal(first.child.exitCode, null, '原本的還在跑');

    fs.appendFileSync(path.join(project, 'server', 'home', 'app.ts'), '\n// 更新過\n');
    const updated = start();
    assert.equal(await updated.exited, 0);
    assertBoth(updated.output(), /^提醒：正在跑的是舊版程式/, new RegExp(`^Note: an older version is still running\\. Stop it first \\(process ${first.child.pid}, press Ctrl\\+C in its terminal\\), then run npm start again\\.$`));
    assert.equal((await until(() => updated.opened().length && updated.opened(), '一樣打開')).length, 1);
  } finally {
    await browser.close();
    await first.stop();
  }
  assert.equal(fs.existsSync(path.join(h.home, 'home-server.json')), false, '關掉後不留登記');
});

test('T2 預設 port 被占用時換一個，印出的網址打得開', () => withDefaultPort(async () => {
  const release = await occupy(DEFAULT_PORT); // 已經有別的程式占著時是 null，一樣算被占用
  const run = launch(makeHome());
  try {
    const url = await run.printed();
    assert.notEqual(new URL(url).port, String(DEFAULT_PORT));
    assertBoth(run.output(), /^port 4317 被別的程式占用/, new RegExp(`^Port 4317 is used by another program\\. Using ${new URL(url).port} instead\\.$`));
    assert.equal((await raw(url, url)).status, 200);
  } finally {
    await run.stop();
    await release?.();
  }
}));

test('T3b 強制關掉之後留下的登記不算數；兩個同時啟動只會有一個 server', async () => {
  const h = makeHome();
  const args = ['--port', String(await freePort())];
  const killed = launch(h, { args });
  await killed.printed();
  await killed.stop('SIGKILL');
  const both = [launch(h, { args }), launch(h, { args })];
  try {
    const urls = await Promise.all(both.map((b) => b.printed()));
    assert.equal(new URL(urls[0]).host, new URL(urls[1]).host);
    await until(() => both.some((b) => b.child.exitCode === 0), '其中一個只負責打開瀏覽器');
    assert.equal(both.filter((b) => b.child.exitCode === null).length, 1);
  } finally {
    for (const b of both) await b.stop();
  }
});

test('T4 Node 太舊時說明需要的版本，結束碼非 0', () => {
  const fake = path.join(tempDir(), 'old-node.cjs');
  fs.writeFileSync(fake, "Object.defineProperty(process, 'versions', { value: Object.assign({}, process.versions, { node: '22.9.0' }) });");
  const r = spawnSync(process.execPath, ['-r', fake, entry], { encoding: 'utf8', env: { ...makeHome().env, BROWSER: 'none' } });
  assert.notEqual(r.status, 0);
  assertBoth(r.stderr, /需要 Node\.js 24 以上，現在是 22\.9\.0/, /^Whiteboard Tutor needs Node\.js 24 or later\. This is 22\.9\.0\. Update Node\.js, then try again\.$/);
});

test('還沒跑過 npm install：說要先執行它，不丟原始的錯誤，結束碼非 0', async () => {
  const run = launch(makeHome(), { program: path.join(freshCopy({ installed: false }), 'bin', 'home.cjs') });
  assert.equal(await run.exited, 1);
  assertBoth(run.output(), /^沒辦法啟動：找不到需要的套件，請先在這個資料夾執行 npm install。$/, /^Can’t start: some packages are missing\. Run npm install in this folder first\.$/);
  assert.doesNotMatch(run.output(), /Cannot find|node:internal/);
});

test('--port 填錯、打不開瀏覽器、在跑的首頁沒有回應：中英各一行', async () => {
  const wrong = launch(makeHome(), { args: ['--port', '70000'] });
  assert.equal(await wrong.exited, 1);
  assertBoth(wrong.output(), /^--port 要是 1–65535 的整數$/, /^--port must be a whole number from 1 to 65535$/);

  const h = makeHome();
  const run = launch(h, { env: { BROWSER: path.join(h.home, 'no-such-browser') } });
  try {
    await until(() => /open the address above yourself/.test(run.output()), '說打不開瀏覽器');
    assertBoth(run.output(), /^沒辦法自動打開瀏覽器，請自己打開上面的網址。$/, /^Can’t open the browser\. Please open the address above yourself\.$/);
  } finally {
    await run.stop();
  }

  const broken = http.createServer((req, res) => res.writeHead(500).end());
  await new Promise((r) => broken.listen(0, '127.0.0.1', r));
  try {
    fs.writeFileSync(path.join(h.home, 'home-server.json'), JSON.stringify({ pid: process.pid, start: processStart(process.pid), port: broken.address().port, version: 'x' }));
    const again = launch(h);
    assert.equal(await again.exited, 1);
    assertBoth(again.output(), new RegExp(`^沒辦法啟動：首頁（程序 ${process.pid}）沒有回應，請先關掉它再試一次$`), new RegExp(`^Can’t start: the home page \\(process ${process.pid}\\) isn’t responding\\. Stop it first, then try again\\.$`));
  } finally {
    broken.closeAllConnections();
    broken.close();
  }
});

test('T5、設計 T55 沒有 cookie、假造的 cookie、用過的代碼都進不來；別的 port 收不到長期鑰匙', async () => {
  const home = await startHome();
  const other = await startHome();
  const seen = [];
  const neighbor = http.createServer((req, res) => {
    seen.push(req.headers.cookie ?? '');
    res.end('ok');
  });
  await new Promise((r) => neighbor.listen(0, '127.0.0.1', r));
  try {
    const id = await home.start('只有我能看的主題');
    const used = home.run.output().match(/http:\S+/)[0];
    const [name, value] = home.cookie().split('=');
    const forged = [undefined, `${name}=${'a'.repeat(48)}.${'b'.repeat(64)}`, `${name}=${value.slice(0, -1)}${value.endsWith('0') ? '1' : '0'}`, `${name}=${other.cookie().split('=')[1]}`];
    for (const cookie of forged) {
      const headers = cookie ? { cookie } : {};
      for (const target of ['/', `/lessons/${id}`, '/api/lessons', `/api/lessons/${id}`, `/api/lessons/${id}/stream`, '/api/preferences', '/api/teachers', used]) {
        const res = await raw(home.base, target, { headers });
        assert.equal(res.status, 401, `${target} ${cookie}`);
        assert.match(res.text, /在白板家教的資料夾裡執行 npm start，會自動用預設瀏覽器打開首頁。如果你用的是別的瀏覽器，把終端機印出的網址貼過來。/);
        for (const place of [skillDir, home.h.home]) assert.ok(!res.text.includes(place), '沒有本機路徑');
        assert.doesNotMatch(res.text, /只有我能看的主題/);
        assert.equal(res.headers['set-cookie'], undefined);
      }
      assert.equal((await raw(home.base, '/api/lessons', { method: 'POST', headers, body: { topic: '偷開', mode: 'topic' } })).status, 401);
    }
    assert.equal((await raw(home.base, '/api/enter', { method: 'POST', body: { at: Date.now(), proof: 'x'.repeat(64) } })).status, 401);
    assert.equal((await home.api('GET', used)).status, 302, '已經進門的瀏覽器打開用過的代碼照樣放行');
    assert.equal((await home.api('GET', '/api/lessons')).json.lessons.length, 1);

    const page = await home.page();
    await page.goto(`http://127.0.0.1:${neighbor.address().port}/`);
    const key = fs.readFileSync(path.join(home.h.home, 'home.key'), 'utf8').trim();
    assert.match(seen[0], new RegExp(name), '瀏覽器的 cookie 不分 port，確實會送過去');
    for (const c of seen) assert.equal(c.includes(key), false);
    assert.equal(fs.statSync(path.join(home.h.home, 'home.key')).mode & 0o777, 0o600);
    assert.equal(home.run.output().includes(key), false);

    await home.restart();
    assert.equal((await home.api('GET', '/api/lessons')).status, 200, '重開之後原本的分頁還能用');
    assert.notEqual(await enter(await home.run.printed()), home.cookie(), '每個瀏覽器的 cookie 不同');
  } finally {
    neighbor.close();
    neighbor.closeAllConnections();
    await Promise.all([home.close(), other.close()]);
  }
});

test('課程資料的根目錄只有本人打得開：第一次啟動就是，原本放寬的在啟動時收緊', async () => {
  const base = makeHome();
  const root = path.join(base.home, '課程');
  const h = { home: root, env: { ...base.env, WHITEBOARD_TUTOR_HOME: root } };
  for (const before of ['還沒有', '放寬的']) {
    if (before === '放寬的') fs.chmodSync(root, 0o755);
    const run = launch(h);
    try {
      await run.printed();
      assert.equal(fs.statSync(root).mode & 0o777, 0o700, before);
    } finally {
      await run.stop();
    }
  }
});

test('T6 其他網站的 Origin 或 Host 被拒絕，課程資料沒有改變', async () => {
  const home = await startHome();
  try {
    const { host, port } = new URL(home.base);
    const before = (await home.api('GET', '/api/preferences')).json.tutor;
    const wrong = [{ origin: 'https://evil.example' }, { origin: 'null' }, { origin: `http://localhost:${port}` }, { origin: `http://127.0.0.1:1` }, { host: 'evil.example' }, { host: `localhost:${port}` }, { host: `evil.example:${port}`, origin: `http://evil.example:${port}` }];
    for (const headers of wrong) {
      const send = (method, target, body) => raw(home.base, target, { method, body, headers: { ...home.headers(), ...headers } });
      assert.equal((await send('POST', '/api/lessons', { topic: '別人開的', mode: 'topic' })).status, 403, JSON.stringify(headers));
      assert.equal((await send('PUT', '/api/preferences', { tutor: 'fixer' })).status, 403);
      assert.equal((await send('GET', '/api/lessons')).status, 403);
    }
    // 表單送得出來的格式也不收
    const form = await raw(home.base, '/api/lessons', { method: 'POST', headers: { ...home.headers(), 'content-type': 'text/plain' }, body: { topic: '別人開的', mode: 'topic' } });
    assert.equal(form.status, 415);
    assert.deepEqual((await home.api('GET', '/api/lessons')).json, { unreadable: 0, lessons: [] });
    assert.equal((await home.api('GET', '/api/preferences')).json.tutor, before);
    const ok = await raw(home.base, '/api/preferences', { method: 'PUT', body: { tutor: 'fixer' }, headers: { ...home.headers(), origin: `http://${host}` } });
    assert.equal(ok.json.tutor, 'fixer');
  } finally {
    await home.close();
  }
});
