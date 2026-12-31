// 再繼續上的課：上一次的複習包留著，終端機照樣下得了課。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import { events } from '../helpers.mjs';
import { startServer } from '../server-helpers.mjs';
import { closeBrowser, withHome } from '../home-helpers.mjs';
import { ANSWER, post, terminalLesson } from './saved-lesson-helpers.mjs';

after(closeBrowser);
/** 上完一堂課，再繼續上並問一題，等老師答完。 */
const goOn = async (home, id) => {
  await post(home, id, { kind: 'end' });
  await home.whenStatus(id, 'done');
  await post(home, id, { kind: 'reopen' });
  assert.equal((await post(home, id, { kind: 'ask', type: 'chat', text: '再講一次' })).status, 200);
  return home.whenStatus(id, 'ready');
};

// ---- X2 ----
test('X2 再繼續上並發問之後，網頁上仍下載得到上一次的複習包', () => withHome({}, async (home) => {
  const id = await home.start('季風');
  await home.whenStatus(id, 'ready');
  await goOn(home, id);
  const page = await home.page(`/lessons/${id}`);
  const saving = page.waitForEvent('download');
  await page.getByRole('link', { name: '下載上一次的複習包' }).click();
  const saved = fs.readFileSync(await (await saving).path(), 'utf8');
  assert.ok(saved.includes('重點整理') && !saved.includes('第 2 塊板書'));
}));

// ---- X6 ----
test('X6 在網頁再繼續上的課，終端機 end 真的下課；再執行一次回最後那一筆', () => withHome({}, async (home) => {
  const id = await home.start('作業', { mode: 'homework' });
  await home.whenStatus(id, 'ready');
  await goOn(home, id);
  const dir = home.lessonDir(id);
  const end = () => JSON.parse(home.h.run(['end', dir]).stdout).seq;
  const seq = end();
  assert.deepEqual([events(dir).at(-1).name, events(dir).at(-1).seq], ['lesson_ended', seq]);
  assert.equal(end(), seq);
  assert.equal(events(dir).filter((e) => e.name === 'lesson_ended').length, 2);
  assert.equal((await home.lesson(id)).status, 'done');
  assert.ok((await home.api('GET', `/api/lessons/${id}`)).json.blueprint.includes(ANSWER), '下課了就看得到解答');
}));

// ---- Y1 ----
test('Y1 被網頁接手或再繼續上的課：終端機 export 說明原因、停掉白板 server 也不蓋掉上一次的複習包；下課之後照常', () => withHome({}, async (home) => {
  const id = await home.start('作業', { mode: 'homework' });
  await home.whenStatus(id, 'ready');
  await goOn(home, id);
  const dir = home.lessonDir(id);
  const review = () => fs.readFileSync(path.join(dir, 'review.html'), 'utf8');
  const last = review();
  assert.ok(last.includes(ANSWER));
  const refused = home.h.run(['export', dir]);
  assert.deepEqual([refused.status, refused.stdout], [1, '']);
  assert.match(refused.stderr, /再繼續上/);
  const server = await startServer(home.h, dir);
  assert.equal((await server.stop()).code, 0);
  assert.equal(review(), last);

  assert.equal(home.h.run(['end', dir]).status, 0);
  assert.equal(home.h.run(['export', dir]).status, 0);
  assert.ok(review().includes('第 2 塊板書'));

  const taken = terminalLesson(home, '接手的課');
  const there = await startServer(home.h, taken.dir);
  assert.equal((await home.api('POST', `/api/lessons/${taken.id}/takeover`, {})).status, 200);
  await there.exited;
  assert.equal(fs.existsSync(path.join(taken.dir, 'review.html')), false);
  assert.match(home.h.run(['export', taken.dir]).stderr, /已經被網頁接手/);
}));
