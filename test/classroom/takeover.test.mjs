// 從網頁接手正在終端機上的課。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { jsonl, newLesson, until, VALID_BLUEPRINT } from '../helpers.mjs';
import { postEvent } from '../server-helpers.mjs';
import { asked, plainTurn } from '../fake-teacher.mjs';
import { closeBrowser, withHome } from '../home-helpers.mjs';
import { servers, serve, post, terminalLesson } from './terminal-helpers.mjs';

after(closeBrowser);
after(() => servers.forEach((s) => s.child.kill('SIGKILL'))); // 測試中途失敗時也不留下

const takeover = (home, id) => home.api('POST', `/api/lessons/${id}/takeover`, {});

test('T99 從網頁接手：終端機的白板 server 結束，可以從網頁繼續上課；之後終端機寫入與重開都報錯', () => withHome({}, async (home) => {
  const { dir, id } = terminalLesson(home);
  assert.deepEqual([(await takeover(home, id)).status, (await takeover(home, id)).json.error.code], [409, 'not_terminal']);
  const server = await serve(home.h, dir);
  await postEvent(server.url, { name: 'learner_said', type: 'chat', text: '還沒回答的' });
  const res = await takeover(home, id);
  assert.equal(res.status, 200);
  assert.deepEqual([res.json.status, res.json.takenOver, res.json.owesTurn, res.json.seen], ['ready', true, true, 3]);
  assert.deepEqual(await server.exited, { code: 0, signal: null });
  for (const [args, input] of [[['turn', dir, '-'], jsonl(plainTurn(9))], [['say', dir, '終端機插話']], [['tutor', dir, 'fixer']],
    [['plan', dir, '-'], VALID_BLUEPRINT], [['end', dir]], [['serve', dir]]]) {
    const r = home.h.run(args, { input });
    assert.deepEqual([r.status, r.stdout], [1, ''], args[0]);
    assert.match(r.stderr, /已經被網頁接手/, args[0]);
  }
  await post(home, id, { kind: 'retry' });
  assert.equal((await home.whenStatus(id, 'ready')).turns, 2);
  assert.match(asked(home.teacher.of('turn')[0]), /還沒回答的/);
}));

test('T99b 接手還沒開始教的課：變成沒準備好，重試就備課；終端機匯入的教材老師收得到', () => withHome({}, async (home) => {
  const dir = newLesson(home.h, '剛開的課', { plan: false });
  const id = path.basename(dir);
  assert.deepEqual([(await home.lesson(id)).status, (await home.api('DELETE', `/api/lessons/${id}`)).json.error.code],
    ['terminal_preparing', 'terminal']);
  const server = await serve(home.h, dir);
  await fetch(`${server.url}material/file?name=${encodeURIComponent('筆記.txt')}`, { method: 'POST', body: '季風是風向隨季節改變' });
  assert.equal((await takeover(home, id)).json.status, 'not_ready');
  await post(home, id, { kind: 'retry' });
  await home.whenStatus(id, 'ready');
  assert.match(home.teacher.of('plan')[0].prompt, /季風是風向隨季節改變/);
}));

test('T99c 網頁開的課在終端機匯入教材：接手後老師收得到，只收一次', () => withHome({}, async (home) => {
  const id = await home.start('季風');
  await home.whenStatus(id, 'ready');
  const server = await serve(home.h, home.lessonDir(id));
  await fetch(`${server.url}material/file?name=${encodeURIComponent('筆記.txt')}`, { method: 'POST', body: '終端機匯入的內容' });
  assert.equal((await takeover(home, id)).status, 200);
  await post(home, id, { kind: 'retry' });
  await home.whenStatus(id, 'ready');
  assert.match(home.teacher.of('turn')[1].prompt, /終端機匯入的內容/);
  assert.deepEqual((await home.lesson(id)).materials.map((m) => m.name), ['筆記.txt']);
}));

test('T99d 程序編號被別的程式用走了：不算正在終端機上課，也不會停掉那個程式', () => withHome({}, async (home) => {
  const mine = terminalLesson(home);
  const other = terminalLesson(home, '另一堂課');
  const server = await serve(home.h, other.dir);
  try {
    fs.writeFileSync(path.join(mine.dir, 'server.json'),
      JSON.stringify({ port: server.port, pid: server.child.pid, startedAt: new Date(Date.now() - 3_600_000).toISOString() }));
    assert.equal((await home.lesson(mine.id)).status, 'ready');
    assert.equal((await takeover(home, mine.id)).json.error.code, 'not_terminal');
    assert.equal((await home.lesson(other.id)).status, 'terminal');
  } finally {
    await server.stop();
  }
}));

test('T30 接手前匯出的複習包：接手時留著不動，打得開', () => withHome({}, async (home) => {
  const { dir, id } = terminalLesson(home);
  assert.equal(home.h.run(['export', dir]).status, 0);
  const review = path.join(dir, 'review.html');
  const before = fs.readFileSync(review, 'utf8');
  await serve(home.h, dir);
  assert.equal((await takeover(home, id)).status, 200);
  assert.ok(fs.readFileSync(review, 'utf8') === before, '還是接手前那一份');
  const page = await home.page(`/lessons/${id}`);
  await page.goto(pathToFileURL(review).href);
  await page.locator('[data-id="t1"]').waitFor();
}));

test('按下接手的那一刻終端機又重開了這堂課：說明還沒接手、再按一次就可以；中英文都是', () => withHome({}, async (home) => {
  const { dir, id } = terminalLesson(home);
  await serve(home.h, dir);
  for (const [locale, open, yes, words] of [
    ['zh-TW', '從網頁接手', '確定接手', '終端機那邊剛剛重新打開了這堂課，所以還沒接手。要接手的話再按一次。'],
    ['en-US', 'Take over here', 'Take over', 'The terminal just opened this lesson again, so nothing changed. Press again to take over.'],
  ]) {
    const page = await home.page(`/lessons/${id}`, { locale });
    const body = JSON.stringify({ error: { code: 'terminal', message: '這堂課正在終端機上課' } });
    await page.route('**/takeover', (r) => r.fulfill({ status: 409, contentType: 'application/json', body }));
    await page.getByRole('button', { name: open }).click();
    await page.getByRole('button', { name: yes, exact: true }).click();
    await page.getByRole('alert').getByText(words).waitFor();
    if (locale === 'zh-TW') continue;
    await page.unrouteAll();
    await page.getByRole('button', { name: yes, exact: true }).click();
    await until(async () => (await home.lesson(id)).takenOver, '接手了');
  }
}));
