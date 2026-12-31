// 一回合可以分兩段送（文字先出、圖和考題後到），等待時顯示大約秒數。
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { makeHome, newLesson, commands, jsonl, choices, write, say, sendTurn, sleep } from '../../helpers.mjs';
import { liveSession, closeBrowser, assertUiTexts, uiTexts } from '../../browser.mjs';

after(closeBrowser);

const first = (id = 'intro', space = 'redis_arch') => write(id, '<p>開場</p>', space, 'Redis 架構');
const diagram = (id, board = 'redis_arch') => ({ do: 'show', id, as: 'sketch', caption: '圖', board,
  svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300">'
    + '<rect x="20" y="20" width="360" height="260" fill="none" stroke="#2563A8" stroke-width="3"/></svg>' });
const waitStatus = (page, text) =>
  page.waitForFunction((t) => document.querySelector('.wb-status').textContent === t, text, { timeout: 5000 });

test('T98 turn --part：前段不帶 ask，後段接同一回合、n 接續；下一次才是新回合', () => {
  const h = makeHome();
  const dir = newLesson(h);
  assert.deepEqual(sendTurn(h, dir, [say('先講'), first()], { part: true }), { turn: 1, count: 2, part: true });
  assert.deepEqual(sendTurn(h, dir, [diagram('d'), choices()]), { turn: 1, count: 2 });
  assert.deepEqual(commands(dir).map((c) => [c.turn, c.n]), [[1, 0], [1, 1], [1, 2], [1, 3]]);
  assert.equal(sendTurn(h, dir, [say('下一回合'), choices()]).turn, 2);
  const bad = (cmds, args) => h.run(['turn', dir, '-', ...args], { input: jsonl(cmds) });
  assert.match(bad([say('x'), choices()], ['--part']).stderr, /ask 留到後段/);
  assert.match(bad([say('x')], ['--part', '--final']).stderr, /--part/);
  assert.match(bad([say('x')], []).stderr, /剛好一個 ask 結尾/);
  assert.equal(commands(dir).length, 6, '拒收時不寫入');
});

test('T98b 兩段合起來仍算同一回合：插圖每回合上限跨段計算；前段送出後下課，仍能送收尾回合', () => {
  const h = makeHome();
  h.env.GEMINI_API_KEY = 'test-key';
  const dir = newLesson(h);
  const pic = (id) => ({ do: 'show', id: id, as: 'picture', describe: 'a cat', caption: '貓', board: 'redis_arch' });
  sendTurn(h, dir, [first(), pic('p1')], { part: true });
  assert.match(h.run(['turn', dir, '-'], { input: jsonl([pic('p2'), choices()]) }).stderr, /一回合最多 1 張/);
  h.run(['end', dir]);
  assert.equal(sendTurn(h, dir, [say('收尾')], { final: true }).turn, 2);
});

test('T99 前段一到就開始寫、顯示「老師繼續寫…」；重新整理也一樣；後段到了接著播，圖跟前段的板書同一列', async () => {
  const s = await liveSession({ width: 1440 });
  try {
    s.turn([say('先講文字'), first('a')], { part: true });
    await s.page.waitForSelector('.wb-item[data-id="a"]');
    await waitStatus(s.page, '老師繼續寫…');
    assert.equal(await s.page.locator('.wb-transcript').isVisible(), true, '剛講的那句留著');
    assert.ok(await s.page.locator('.wb-status').evaluate((el) => el.classList.contains('is-busy')));
    await s.page.reload();
    await waitStatus(s.page, '老師繼續寫…');
    s.turn([diagram('d'), say('選一個'), choices()]);
    await s.page.waitForSelector('.wb-choice');
    assert.equal(await s.page.locator('.wb-status').innerText(), '');
    const tops = await s.page.evaluate(() => ['a', 'd'].map((id) => document.querySelector(`[data-id="${id}"]`).offsetTop));
    assert.equal(tops[0], tops[1]);
  } finally {
    await s.close();
  }
});

test('T99b 前段播到一半學習者就打字：後段照樣補上白板，但不再跳出這回合的選項；提示留到老師回應', async () => {
  const s = await liveSession({ width: 1440 });
  try {
    s.turn([say('先講文字'), first('a')], { part: true });
    await waitStatus(s.page, '老師繼續寫…');
    await s.page.locator('.wb-input input').fill('等一下');
    await s.page.locator('.wb-input input').press('Enter');
    await waitStatus(s.page, '老師正在準備…');
    s.turn([diagram('d'), choices()]);
    await s.page.waitForSelector('.wb-item[data-id="d"]');
    await sleep(500);
    assert.equal(await s.page.locator('.wb-choice').count(), 0);
    assert.equal(await s.page.locator('.wb-status').innerText(), '老師正在準備…');
    s.turn([say('你說'), choices()]);
    await s.page.waitForSelector('.wb-choice');
  } finally {
    await s.close();
  }
});

test('T100 等老師時顯示大約秒數並倒數，數完改成「快好了」；下次照最近的實際時間估', async () => {
  const s = await liveSession({ width: 1440 });
  try {
    await s.page.evaluate(() => localStorage.setItem('whiteboard-tutor:reply-seconds', '[2]'));
    await s.page.reload();
    s.turn([say('選'), first('a'), choices()]);
    await s.page.locator('.wb-choice').first().click();
    const eta = s.page.locator('.wb-eta');
    await eta.waitFor({ state: 'visible' });
    assert.equal(await eta.innerText(), '約 2 秒');
    assertUiTexts(await uiTexts(s.page));
    await sleep(2300);
    assert.equal(await eta.innerText(), '快好了');
    await sleep(1500);
    s.turn([say('好'), choices()]);
    await s.page.waitForSelector('.wb-choice');
    assert.equal(await eta.isVisible(), false);
    const saved = await s.page.evaluate(() => JSON.parse(localStorage.getItem('whiteboard-tutor:reply-seconds')));
    assert.equal(saved.length, 2);
    assert.ok(saved[1] >= 3 && saved[1] <= 7, JSON.stringify(saved));
  } finally {
    await s.close();
  }
});
