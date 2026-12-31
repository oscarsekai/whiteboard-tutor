// 互動圖的「問老師」：附上、送出、送不出去（T130–T134）。
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { choices, question, write, sleep, events } from '../../../helpers.mjs';
import { closeBrowser, uiTexts, assertUiTexts } from '../../../browser.mjs';
import { interactive, widgetHtml, card, inside, num, usable, dragTo, said, ask, chip, STEPS, board,
  session } from '../../../interactive-helpers.mjs';

after(closeBrowser);
const input = (page) => page.locator('.wb-input input');
const lastMessage = async (s) => {
  for (let i = 0; i < 40; i++) {
    const e = events(s.dir).at(-1);
    if (e.name === 'learner_said') return e;
    await sleep(50);
  }
  throw new Error('事件沒有寫入');
};
const messages = (s) => events(s.dir).filter((e) => e.name === 'learner_said');

test('T130 不合格的數值或 201 個字元的狀態句：「附上」仍是上一次合格的', () => session(async (s, page) => {
  s.turn([interactive('w', { html: widgetHtml(`
const bad = (id, f) => { const el = document.createElement('button'); el.id = id; el.textContent = id; el.onclick = f;
document.body.append(el); };
bad('x1', () => board.report({ a: [1] }, '壞的一'));
bad('x2', () => board.report({ a: 1 }, 'x'.repeat(201)));
bad('x3', () => board.report({ a: () => 1 }, '壞的三'));
bad('x4', () => board.report({ a: NaN }, '壞的四'));
bad('ok', () => board.report({ a: 1 }, '  好的  '));`) }), choices()]);
  await usable(page);
  await ask(page);
  assert.equal(await chip(page).locator('span').innerText(), '附上：甲 10、乙 20');
  for (const id of ['x1', 'x2', 'x3', 'x4']) await inside(page).locator(`#${id}`).click();
  await sleep(100);
  assert.equal(await chip(page).locator('span').innerText(), '附上：甲 10、乙 20');
  await inside(page).locator('#ok').click();
  await page.waitForFunction(() => document.querySelector('.wb-ask-chip span').textContent === '附上：好的');
}));

test('T131 問老師：老師停下、輸入框上方出現附上、送出 interactive 帶當下的數值；送出後收掉、面板回顯', () => session(async (s, page) => {
  s.turn([board, interactive('w', { walk: STEPS }), choices()]);
  await page.waitForSelector(`${card()} .wb-widget-foot`);
  await said(page, STEPS[0].words);
  await page.waitForFunction(() => document.querySelectorAll('.wb-kc.is-read').length >= 2);
  await ask(page);
  await sleep(60);
  const a = await num(page, 'a');
  assert.ok(a > 10 && a < 80, `停在中間：${a}`);
  await sleep(400);
  assert.equal(await num(page, 'a'), a);
  assert.equal(await chip(page).locator('span').innerText(), `附上：甲 ${a}、乙 20`);
  assert.equal(await input(page).evaluate((el) => el === document.activeElement), true);
  const [chipBox, inputBox] = [await chip(page).boundingBox(), await input(page).boundingBox()];
  assert.ok(chipBox.y + chipBox.height <= inputBox.y);
  assertUiTexts(await uiTexts(page));
  await page.keyboard.type('為什麼這裡這麼久？');
  await page.keyboard.press('Enter');
  const { seq, timestamp, turn, clientId, ...ev } = await lastMessage(s);
  assert.deepEqual(ev,
    { name: 'learner_said', type: 'interactive', text: '為什麼這裡這麼久？', target: { board: 'redis_arch', id: 'w', excerpt: '拖拖看甲和乙' },
    values: { a, b: 20, mode: '慢' }, state: `甲 ${a}、乙 20` });
  assert.equal(await chip(page).isVisible(), false);
  assert.equal(await input(page).inputValue(), '');
  assert.equal(await page.locator('.wb-echo').innerText(), `為什麼這裡這麼久？（甲 ${a}、乙 20）`);
}, { query: '?cps=3&wcps=1000' }));

test('T131b 收到第一次合格的回報之前，「問老師」是灰的', () => session(async (s, page) => {
  s.turn([interactive('w', { html: widgetHtml().replace(/\nshow\(\);\n/, '\nsetTimeout(show, 1200);\n') }), choices()]);
  await page.waitForSelector(`${card()} .wb-widget-ask`);
  assert.equal(await page.locator(`${card()} .wb-widget-ask`).isDisabled(), true);
  await usable(page);
}));

test('T132 附著時再調，狀態句跟著變；留空送出的文字是「解釋一下現在這個狀態」', () => session(async (s, page) => {
  s.turn([interactive(), choices()]);
  await usable(page);
  await ask(page);
  const a = await dragTo(page, 'a', 65);
  await page.waitForFunction((t) => document.querySelector('.wb-ask-chip span').textContent === t, `附上：甲 ${a}、乙 20`);
  await input(page).press('Enter');
  const ev = await lastMessage(s);
  assert.deepEqual([ev.type, ev.text, ev.values.a], ['interactive', '解釋一下現在這個狀態', a]);
}));

test('T133 按 ✕、改按選項、快速回應、板書的提問：照原本的格式送、不帶數值，「附上」收掉、字留著', async () => {
  const cases = {
    chat: async (page) => {
      await chip(page).locator('button').click();
      assert.equal(await chip(page).isVisible(), false);
      assert.equal(await input(page).inputValue(), '打到一半');
      await input(page).press('Enter');
    },
    choice: (page) => page.locator('.wb-choice').first().click(),
    quick: async (page) => {
      await page.locator('.wb-raise-btn').click();
      await page.locator('.wb-quick button').first().click();
    },
    item: async (page) => {
      await page.locator(card('t')).click();
      await page.locator('.wb-bubble button').first().click();
    },
  };
  await Promise.all(Object.entries(cases).map(([type, act]) => session(async (s, page) => {
    await s.turnInBackground([board, interactive(), choices()]);
    await usable(page);
    await page.waitForSelector('.wb-choice');
    await ask(page);
    await input(page).fill('打到一半');
    await act(page);
    const ev = await lastMessage(s);
    assert.equal(ev.type, type);
    assert.ok(!('values' in ev) && !('state' in ev), type);
    assert.equal(await chip(page).isVisible(), false, type);
    assert.equal(await input(page).inputValue(), type === 'chat' ? '' : '打到一半', type);
  })));
});

test('T133b 附著的那張被改寫、換成靜態圖時收掉；按另一張的「問老師」就換成那一張', () => session(async (s, page) => {
  const leave = widgetHtml("addEventListener('keyup', (e) => { if (e.key === 'q') location.href = 'about:blank'; });");
  s.turn([interactive('w', { html: leave }), choices()]);
  await usable(page);
  s.turn([interactive('w2', { html: widgetHtml().replace("'甲 '", "'第二張 甲 '") }), choices()]);
  await usable(page, 'w2');
  await sleep(1200);
  await ask(page, 'w2');
  assert.match(await chip(page).locator('span').innerText(), /第二張/);
  await input(page).fill('打到一半');
  // 改寫的是另一張：不受影響
  s.turn([interactive('w', { html: leave, caption: '改寫過' }), choices()]);
  await page.waitForFunction(() => document.querySelector('[data-id="w"] figcaption').textContent === '改寫過');
  assert.equal(await chip(page).isVisible(), true);
  await usable(page);
  await sleep(1200);
  await ask(page);
  assert.doesNotMatch(await chip(page).locator('span').innerText(), /第二張/);
  await dragTo(page, 'a', 40);
  await page.keyboard.press('q');
  await page.waitForSelector(`${card()} #static-box`);
  assert.equal(await chip(page).isVisible(), false);
  assert.equal(await input(page).inputValue(), '打到一半');
  await sleep(200);
  await ask(page, 'w2');
  assert.equal(await chip(page).isVisible(), true);
  s.turn([interactive('w2', { caption: '改寫過' }), choices()]);
  await page.waitForFunction(() => document.querySelector('[data-id="w2"] figcaption').textContent === '改寫過');
  assert.equal(await chip(page).isVisible(), false);
  assert.equal(await input(page).inputValue(), '打到一半');
}));

test('T134 送出失敗：字和「附上」都放回來，留空的放回空白；已下課只放回字', () => session(async (s, page) => {
  let status = 500;
  await page.route('**/event', (r) => r.fulfill({ status, contentType: 'application/json', body: '{}' }));
  s.turn([interactive(), choices()]);
  await usable(page);
  const a = await dragTo(page, 'a', 65);
  await ask(page);
  await input(page).fill('為什麼？');
  await input(page).press('Enter');
  await page.waitForFunction(() => document.querySelector('.wb-status').textContent === '送出失敗，請再試一次');
  assert.equal(await input(page).inputValue(), '為什麼？');
  assert.equal(await chip(page).locator('span').innerText(), `附上：甲 ${a}、乙 20`);
  await input(page).fill('');
  await input(page).press('Enter');
  await sleep(300);
  assert.equal(await input(page).inputValue(), '');
  assert.equal(await chip(page).isVisible(), true);
  status = 409;
  await input(page).fill('還在嗎？');
  await input(page).press('Enter');
  await page.waitForSelector('body.is-ended');
  await sleep(200);
  assert.equal(await input(page).inputValue(), '還在嗎？');
  assert.equal(await chip(page).isVisible(), false);
  assert.equal(messages(s).length, 0);
}));

test('英文版 T13 老師請學習者自己寫的時候按「問老師」，游標進大的輸入框，問題從那裡送出', () => session(async (s, page) => {
  s.turn([interactive(), question('q', '<p>甲是多少？</p>', 'redis_arch'), { do: 'ask', about: 'write', options: ['給我提示'] }]);
  await usable(page);
  await page.locator('.wb-write').waitFor();
  await ask(page);
  assert.equal(await page.evaluate(() => document.activeElement?.className), 'wb-write');
  await page.keyboard.type('這裡為什麼是十？');
  assert.equal(await page.locator('.wb-write').inputValue(), '這裡為什麼是十？');
  await page.keyboard.press('ControlOrMeta+Enter');
  const ev = await lastMessage(s);
  assert.deepEqual([ev.type, ev.text, ev.state], ['interactive', '這裡為什麼是十？', '甲 10、乙 20']);
}));
