// 還沒打包過就直接用：T14、T15、T39。
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { choices, freshCopy, makeHome, sendTurn, until } from '../helpers.mjs';
import { freePort, raw } from '../home-helpers.mjs';
import { request, startServer } from '../server-helpers.mjs';
import { distOf, inside, lessonIn, readOnly, spareOf, using } from './project-helpers.mjs';

const isPage = (text) => assert.match(text, /^<!DOCTYPE html>[\s\S]*wb-dock[\s\S]*<\/html>\s*$/);

/** 開 serve、拿白板頁、停掉，回傳印了什麼。 */
async function serveOnce(h, dir) {
  const server = await startServer(h, dir);
  let errors = '';
  server.child.stderr.on('data', (d) => (errors += d));
  const page = await request(server.url);
  assert.equal(page.status, 200);
  isPage(page.text);
  assert.deepEqual(await server.stop(), { code: 0, signal: null });
  assert.equal(errors, '');
  assert.match(server.stdout(), /^ready http:\/\/localhost:\d+\/\nillustration svg\n$/);
}

test('T14 沒開過首頁：serve 直接成功；另一份對已有的課 export 也成功，stderr 是空的', async () => {
  const [forServe, forExport] = [using(freshCopy()), using(freshCopy())];
  await serveOnce(forServe, lessonIn(forServe));
  const dir = lessonIn(forExport);
  const review = path.join(dir, 'review.html');
  assert.deepEqual(forExport.run(['export', dir]), { status: 0, stdout: `${review}\n`, stderr: '' });
  isPage(fs.readFileSync(review, 'utf8'));
});

test('T15 兩個程序同時第一次打包：兩個都能用，沒有留下打包到一半的資料夾', async () => {
  const project = freshCopy();
  const both = [using(project), using(project)].map((h) => ({ h, dir: lessonIn(h) }));
  await Promise.all(both.map(({ h, dir }) => serveOnce(h, dir)));
  const [version, ...others] = inside(distOf(project));
  assert.match(version, /^[0-9a-f]{16}$/);
  assert.deepEqual(others, []);
});

test('還在打包就 stop：等它停好才回來，沒有開成、留下複習包；打包時再 serve 同一堂課說已經在開', async () => {
  const project = freshCopy();
  const h = using(project);
  const dir = lessonIn(h);
  const server = h.start(['serve', dir, '--port', String(await freePort())]);
  let printed = '';
  for (const out of [server.stdout, server.stderr]) out.on('data', (d) => (printed += d));
  const exited = new Promise((resolve) => server.on('close', (code) => resolve(code)));
  await until(() => inside(distOf(project)).some((name) => name.startsWith('.building-')), '開始打包', 60_000);
  const second = await startServer(h, dir).catch((e) => e);
  await second.stop?.(); // 不該開得起來；真的開成了就停掉，不然這個測試檔不會結束
  assert.deepEqual([second.code, second.stderr], [1, `這堂課已經有 server 在跑（pid ${server.pid}，還在準備網頁）\n`]);
  assert.deepEqual(h.run(['stop', dir]), { status: 0, stdout: '', stderr: '' });
  assert.equal(await exited, 0);
  assert.equal(printed, '');
  assert.equal(fs.existsSync(path.join(dir, 'server.json')), false);
  isPage(fs.readFileSync(path.join(dir, 'review.html'), 'utf8'));
  assert.equal(inside(distOf(project)).length, 1, '沒有留下打包到一半的');
  await serveOnce(h, dir);
});

test('打包途中網頁畫好了插圖：打包完不拿舊的狀態蓋掉，也不重畫；中途被 stop 也一樣', async () => {
  for (const stopped of [false, true]) {
    const project = freshCopy();
    const h = using(project);
    h.env.GEMINI_API_KEY = 'test-key'; // 送得出插圖；下面的生圖位置連不上，重畫的話會變成失敗
    h.env.WHITEBOARD_TUTOR_IMAGE_ENDPOINT = 'http://127.0.0.1:9/';
    const dir = lessonIn(h);
    sendTurn(h, dir, [{ do: 'show', id: 'pic', board: 'board', as: 'picture', describe: '季風', caption: '季風' }, choices()]);
    const assets = path.join(dir, 'assets.json');
    fs.writeFileSync(assets, JSON.stringify({ 'pic-t2': { status: 'pending' } }));
    const opening = startServer(h, dir).catch((e) => e);
    await until(() => inside(distOf(project)).some((name) => name.startsWith('.building-')), '開始打包', 60_000);
    const drawn = { 'pic-t2': { status: 'ready', file: 'pic-t2.png', mimeType: 'image/png' } };
    fs.writeFileSync(assets, JSON.stringify(drawn));
    if (stopped) assert.equal(h.run(['stop', dir]).status, 0);
    await (await opening).stop?.();
    assert.deepEqual(JSON.parse(fs.readFileSync(assets, 'utf8')), drawn, stopped ? '中途停掉' : '開成了');
  }
});

test('打包有警告時：首頁照樣印出來，終端機的 serve 不印', async () => {
  const [forHome, forServe] = [freshCopy(), freshCopy()];
  for (const project of [forHome, forServe]) {
    fs.appendFileSync(path.join(project, 'player', 'dom.ts'), "\nexport const warned = eval('1');\n");
  }
  const run = using(forHome).launch(['--port', String(await freePort())]);
  await run.printed();
  await run.stop();
  assert.match(run.output(), /eval/);
  const h = using(forServe);
  await serveOnce(h, lessonIn(h));
});

test('T39 專案資料夾不能寫：首頁、serve、export 都成功，成品放在課程資料的資料夾', async () => {
  const project = freshCopy();
  await readOnly([path.join(project, 'web')], async () => {
    for (const use of [
      (h) => serveOnce(h, lessonIn(h)),
      (h) => assert.equal(h.run(['export', lessonIn(h)]).status, 0),
      async (h) => {
        const run = h.launch(['--port', String(await freePort())]);
        const url = await run.printed();
        assert.equal((await raw(url, url)).status, 200);
        assert.equal(await run.stop(), 0);
      },
    ]) {
      const h = using(project, makeHome());
      await use(h);
      assert.equal(inside(spareOf(h)).length, 1);
      assert.match(inside(spareOf(h))[0], /^[0-9a-f]{16}$/);
    }
  });
  assert.deepEqual(inside(distOf(project)), []);
});

test('T39 已有 server 在跑時 serve 照舊拒絕；end、沒有 server 時的 stop 照舊成功；這三種都不打包', async () => {
  const project = freshCopy();
  const h = using(project);
  const dir = lessonIn(h);
  const other = spawn('sleep', ['60']);
  try {
    fs.writeFileSync(path.join(dir, 'server.json'), JSON.stringify({ pid: other.pid, port: 4999 }));
    assert.deepEqual(h.run(['serve', dir]), { status: 1, stdout: '', stderr: `這堂課已經有 server 在跑（pid ${other.pid}，port 4999）\n` });
  } finally {
    other.kill();
  }
  fs.rmSync(path.join(dir, 'server.json'));
  assert.deepEqual(h.run(['stop', dir]), { status: 0, stdout: '', stderr: '' });
  const ended = h.run(['end', dir]);
  assert.deepEqual([ended.status, ended.stderr], [0, '']);
  assert.deepEqual([inside(distOf(project)), inside(spareOf(h))], [[], []]);
});

test('T39 打包不成：首頁說沒辦法啟動，serve、export 說白板頁沒辦法準備；舊的複習包還在', async () => {
  /** 三個都執行一次，回傳各自說的原因。 */
  async function reasons(h) {
    const dir = lessonIn(h);
    const review = path.join(dir, 'review.html');
    fs.writeFileSync(review, '舊的');
    const found = ['serve', 'export'].map((name) => {
      const { status, stdout, stderr } = h.run([name, dir]);
      assert.deepEqual([status, stdout], [1, ''], name);
      return /^白板頁沒辦法準備：(.+)/.exec(stderr)?.[1];
    });
    assert.equal(fs.readFileSync(review, 'utf8'), '舊的');
    assert.equal(fs.existsSync(path.join(dir, 'server.json')), false);
    const run = h.launch();
    assert.equal(await run.exited, 1);
    return [...found, /^沒辦法啟動：(.+)$/m.exec(run.output())?.[1]];
  }
  const locked = freshCopy();
  const h = using(locked);
  fs.mkdirSync(spareOf(h));
  await readOnly([path.join(locked, 'web'), spareOf(h)], async () => {
    for (const why of await reasons(h)) assert.match(why ?? '', /EACCES/);
  });

  const broken = freshCopy();
  fs.appendFileSync(path.join(broken, 'player', 'dom.ts'), '\nconst = 壞掉;\n');
  for (const why of await reasons(using(broken))) assert.ok(why);
  assert.deepEqual(inside(distOf(broken)), [], '沒有留下打包到一半的');
});
