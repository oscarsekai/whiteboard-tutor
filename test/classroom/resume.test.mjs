// 停在上次的地方、接著上、從頭重播、再繼續上：T60–T64。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import { choices, events, say, write } from '../helpers.mjs';
import { asked, plainTurn, until } from '../fake-teacher.mjs';
import { closeBrowser, withHome } from '../home-helpers.mjs';

after(closeBrowser);

const item = (page, id) => page.locator(`[data-id="${id}"]`);
const post = (home, id, event) => home.api('POST', `/api/lessons/${id}/events`, event);
const button = (page, name) => page.getByRole('button', { name });
/** 第一回合兩塊板書，之後照常。 */
const twoBlocks = () => {
  let n = 0;
  return { turn: (call) =>
    call.commands(++n === 1 ? [say('開場'), write('a', '<p>第一塊</p>', 'board', '白板'), write('b', '<p>第二塊</p>', 'board'), choices()]
      : plainTurn(n)) };
};
const seenIs = (home, id, n) => until(async () => (await home.lesson(id)).seen === n, `看到第 ${n} 條`);
/** 等一段時間，確定沒有自己動起來。 */
const settle = (page) => page.waitForTimeout(600);

test('T60 打開或重新整理寫完的課：停在上次看到的地方，不自動播、不呼叫老師', () => withHome({ teacher: twoBlocks() }, async (home) => {
  const id = await home.start('季風');
  await home.whenStatus(id, 'ready');
  assert.equal((await home.api('PUT', `/api/lessons/${id}/seen`, { seen: 2 })).status, 204);
  /** 頁面上要顯示模型名稱，會問清單；那不是叫老師，也不送提示詞。 */
  const called = () => home.teacher.calls.filter((c) => c.step !== 'models').length;
  const calls = called();
  const page = await home.page(`/lessons/${id}`);
  for (const what of ['打開', '重新整理']) {
    await item(page, 'a').waitFor();
    await button(page, '繼續上課').waitFor();
    await settle(page);
    assert.equal(await item(page, 'b').count(), 0, `${what}：沒看過的不自動播`);
    assert.equal(await page.locator('.wb-choice').count(), 0, what);
    if (what === '打開') await page.reload();
  }
  assert.deepEqual([(await home.lesson(id)).seen, called()], [2, calls]);
}));

test('T61、T62 按繼續上課：先播沒看過的，再等回答；都看過了就直接回答那題，不會多一回合', () => withHome({ teacher: twoBlocks() }, async (home) => {
  const id = await home.start('季風');
  await home.whenStatus(id, 'ready');
  await home.api('PUT', `/api/lessons/${id}/seen`, { seen: 4 });
  await post(home, id, { kind: 'answer', turn: 1, optionIndex: 0 });
  await until(async () => (await home.lesson(id)).turns === 2, '離開期間寫了第 2 回合');
  await home.whenStatus(id, 'ready');
  const page = await home.page(`/lessons/${id}`, { fast: false });
  await item(page, 'b').waitFor();
  assert.equal(await item(page, 't2').count(), 0);
  await button(page, '繼續上課').click();
  await item(page, 't2').waitFor();
  assert.equal(await page.locator('.wb-choice').count(), 0, '還沒播完不能回答');
  await page.locator('.wb-choice').first().waitFor();
  await seenIs(home, id, 7);

  await page.reload();
  await button(page, '繼續上課').click();
  await page.locator('.wb-choice').first().waitFor();
  assert.equal(home.teacher.of('turn').length, 2);
  await page.locator('.wb-choice').first().click();
  await item(page, 't3').waitFor();
  await home.whenStatus(id, 'ready');
  assert.deepEqual([home.teacher.of('turn').length, events(home.lessonDir(id)).filter((e) => e.name === 'learner_said').length], [3, 2]);
}));

test('T63 從頭重播：從第一條開始播、看得到當時選的；課程紀錄、上課時間、看到哪裡都不變，結束後回到原本的地方', () => withHome({ teacher: twoBlocks() }, async (home) => {
  const id = await home.start('季風');
  await home.whenStatus(id, 'ready');
  await post(home, id, { kind: 'answer', turn: 1, optionIndex: 1 });
  await until(async () => (await home.lesson(id)).turns === 2, '第 2 回合');
  await home.whenStatus(id, 'ready');
  await home.api('PUT', `/api/lessons/${id}/seen`, { seen: 5 });
  const snapshot = async () => {
    const dir = home.lessonDir(id);
    return { files: fs.readdirSync(dir).filter((f) => fs.statSync(path.join(dir, f)).isFile()).sort()
      .map((f) => [f, fs.readFileSync(path.join(dir, f), 'utf8')]), listed: (await home.api('GET', '/api/lessons')).json };
  };
  const page = await home.page(`/lessons/${id}`);
  await item(page, 'b').waitFor();
  await settle(page);
  const before = await snapshot();
  const calls = home.teacher.calls.length;
  await button(page, '從頭重播').click();
  await page.locator('.wb-choice.is-chosen', { hasText: '換個例子' }).waitFor();
  assert.equal(await item(page, 't2').count(), 0, '第 1 回合的選項出現時，第 2 回合還沒播');
  assert.equal(await page.locator('.wb-input').count(), 0, '重播時不能發問');
  await item(page, 't2').waitFor();
  await page.locator('.wb-choices.is-readonly .wb-choice', { hasText: '繼續' }).waitFor();
  await settle(page);
  assert.deepEqual(await snapshot(), before);
  assert.equal(home.teacher.calls.length, calls);

  await button(page, '結束重播').click();
  await button(page, '繼續上課').waitFor();
  await settle(page);
  assert.equal(await item(page, 't2').count(), 0, '回到上次看到的地方，後面的還沒播');
  await button(page, '繼續上課').click();
  await page.locator('.wb-choice').first().waitFor();
  await seenIs(home, id, 7);
}));

test('T64 再繼續上：舊白板都在；沒發問就離開仍是上完了；發問後老師回答，狀態變成可以繼續', () => withHome({ teacher: twoBlocks() }, async (home) => {
  const id = await home.start('季風');
  await home.whenStatus(id, 'ready');
  assert.equal((await post(home, id, { kind: 'reopen' })).json.error.code, 'bad_status', '還沒上完');
  await post(home, id, { kind: 'end' });
  const { total } = await home.whenStatus(id, 'done');
  await home.api('PUT', `/api/lessons/${id}/seen`, { seen: total });
  assert.equal((await post(home, id, { kind: 'ask', type: 'chat', text: '沒按就問' })).json.error.code, 'bad_status');
  const page = await home.page(`/lessons/${id}`);
  const input = page.locator('.wb-input input');
  await button(page, '再繼續上').click();
  await input.waitFor();
  for (const old of ['a', 'b', 'summary']) assert.equal(await item(page, old).count(), 1, old);
  assert.equal((await home.lesson(id)).status, 'done');

  await page.reload();
  await button(page, '再繼續上').waitFor();
  assert.equal(await input.isVisible(), false, '離開再回來仍是上完了');
  await button(page, '再繼續上').click();
  await input.waitFor();
  await button(page, '結束課程').click(); // 不問了
  await button(page, '再繼續上').click();
  assert.equal((await home.lesson(id)).status, 'done');
  assert.equal(home.teacher.of('final').length, 1);
  await input.fill('那颱風呢？');
  await input.press('Enter');
  await item(page, 't2').waitFor();
  await page.locator('.wb-choice').first().waitFor();
  const l = await home.whenStatus(id, 'ready');
  assert.deepEqual([l.reopened, l.hasReview, l.turns], [false, true, 3]);
  assert.match(asked(home.teacher.of('turn')[1]), /那颱風呢？/);
  assert.equal(await item(page, 'summary').count(), 1);
  assert.equal(await button(page, '再繼續上').count(), 0);
}));
