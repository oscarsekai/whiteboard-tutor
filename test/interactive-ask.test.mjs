// 互動圖的「問老師」（T130–T134）、滾動與拖曳、提問選單、位置留著（T135–T137）、下課（T139）。
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { choices, question, write, say, sleep, events } from './helpers.mjs';
import { closeBrowser, uiTexts, assertUiTexts } from './browser.mjs';
import { interactive, placeholder, widgetHtml, card, inside, num, usable, dragTo, said, settled, ask, chip, STEPS, board, session } from './interactive-helpers.mjs';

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
const bad = (id, f) => { const el = document.createElement('button'); el.id = id; el.textContent = id; el.onclick = f; document.body.append(el); };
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
  assert.deepEqual(ev, { name: 'learner_said', type: 'interactive', text: '為什麼這裡這麼久？', target: { board: 'redis_arch', id: 'w', excerpt: '拖拖看甲和乙' }, values: { a, b: 20, mode: '慢' }, state: `甲 ${a}、乙 20` });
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
    s.turn([board, interactive(), choices()]);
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

test('T135 在互動圖上滾動捲白板、ctrl 滾動縮放、拖曳經過不中斷；比框高的先捲內容；方向鍵歸滑桿', () => session(async (s, page) => {
  const tall = widgetHtml('', '<div style="height:400px"></div><p id="end">底</p>');
  s.turn([interactive('w'), interactive('w', { html: tall, walk: [{ set: { b: 50 }, words: '這一句講解要講得久一點才行。' }] }), choices()]);
  await usable(page);
  await sleep(1200);
  const cam = () => page.evaluate(() => { const m = new DOMMatrix(getComputedStyle(document.querySelector('.wb-world')).transform); return { x: m.e, y: m.f, s: m.a }; });
  const over = async () => {
    const b = await page.locator(`${card()} iframe`).boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  };
  const scrolled = () => inside(page).locator('body').evaluate(() => document.scrollingElement.scrollTop);
  // 方向鍵：滑桿動、講解沒有被跳過
  await inside(page).locator('#a').focus();
  const a0 = await num(page, 'a');
  await page.keyboard.press('ArrowRight');
  await settled(page, { a: a0 + 1, b: await num(page, 'b') });
  assert.equal(await page.locator('.wb-transcript').textContent(), '這一句講解要講得久一點才行。');
  assert.equal(await page.locator('.wb-choice').count(), 0);

  await over();
  const c0 = await cam();
  await page.mouse.wheel(0, 100);
  await sleep(150);
  assert.ok(await scrolled() >= 99, '先捲內容');
  assert.deepEqual(await cam(), c0);
  await page.mouse.wheel(0, 2000);
  await sleep(150);
  assert.deepEqual(await cam(), c0, '捲到底的那一下還是內容');
  await page.mouse.wheel(0, 60);
  await sleep(150);
  assert.equal((await cam()).y, c0.y - 60, '到底之後捲白板');
  await page.mouse.wheel(0, -3000);
  await sleep(150);
  assert.equal(await scrolled(), 0);
  await over();
  await page.mouse.wheel(30, -60);
  await sleep(150);
  assert.deepEqual([(await cam()).x, (await cam()).y], [c0.x - 30, c0.y], '到頂之後捲白板');
  // 縮放：滑鼠底下那一點不動
  await over();
  const anchor = async () => { const b = await page.locator(`${card()} iframe`).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  const p0 = await anchor();
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, 50);
  await page.keyboard.up('Control');
  await sleep(150);
  assert.ok((await cam()).s < 0.7, '縮小');
  const p1 = await anchor();
  assert.ok(Math.abs(p0[0] - p1[0]) < 2 && Math.abs(p0[1] - p1[1]) < 2, JSON.stringify([p0, p1]));

  // 從空白處拖曳經過互動圖
  const b = await page.locator(`${card()} iframe`).boundingBox();
  await page.mouse.move(b.x - 60, b.y + 40);
  const c1 = await cam();
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) {
    await page.mouse.move(b.x - 60 + i * 30, b.y + 40 + i * 5);
    assert.equal(Math.round((await cam()).x - c1.x), i * 30, `第 ${i} 步`);
  }
  await page.mouse.up();
  await sleep(50);
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('iframe')).pointerEvents), 'auto');
}, { query: '?cps=1&wcps=1000' }));

test('T135b 內容沒有比框高：滾動直接捲白板，互動圖不捲', () => session(async (s, page) => {
  s.turn([interactive('w', { height: 300 }), choices()]);
  await usable(page);
  await sleep(1200);
  const b = await page.locator(`${card()} iframe`).boundingBox();
  await page.mouse.move(b.x + 200, b.y + 100);
  await page.mouse.wheel(0, 80);
  await sleep(150);
  const after = await page.locator(`${card()} iframe`).boundingBox();
  assert.equal(Math.round(b.y - after.y), 80);
  assert.equal(await inside(page).locator('body').evaluate(() => document.scrollingElement.scrollTop), 0);
}));

test('T136 滑過、點互動圖不出現提問選單；同一塊白板的板書照樣出現，移進互動圖後收起', () => session(async (s, page) => {
  s.turn([board, interactive(), choices()]);
  await usable(page);
  await sleep(1200);
  const open = () => page.locator('.wb-bubble.is-open').count();
  for (const part of ['.wb-widget-foot span', 'figcaption', 'iframe']) {
    await page.locator(`${card()} ${part}`).hover();
    await sleep(80);
    assert.equal(await open(), 0, part);
  }
  await page.locator(`${card()} figcaption`).click();
  assert.equal(await open(), 0);
  await page.locator(card('t')).hover();
  await page.waitForSelector('.wb-bubble.is-open');
  await page.locator(`${card()} iframe`).hover();
  await sleep(500);
  assert.equal(await open(), 0);
  await page.locator(card('t')).click();
  await page.waitForSelector('.wb-bubble.is-open');
  await page.locator('.wb-raise-btn').click();
  await dragTo(page, 'a', 30);
  await sleep(100);
  assert.equal(await open(), 0, '釘住的也收');
  assert.equal(await page.locator('.wb-raise.is-open').count(), 0, '打開的選單一起收');
}));

test('T137 調過的數值留著：老師又送一回合、鏡頭回來都在；重新整理後回到老師的最後位置', () => session(async (s, page) => {
  s.turn([board, interactive('w', { walk: STEPS }), choices()]);
  await page.waitForSelector('.wb-choice');
  await settled(page, { a: 80, b: 60 });
  const a = await dragTo(page, 'a', 35);
  s.turn([say('換一塊'), write('n', '<p>新的白板</p>', 'next', '下一塊'), choices()]);
  await page.waitForSelector(card('n'));
  await sleep(1200);
  await page.locator('.wb-toc-list button').first().click();
  await sleep(1200);
  await settled(page, { a, b: 60 });
  await page.reload();
  await usable(page);
  await settled(page, { a: 80, b: 60 });
}));

test('T139 下課後互動圖照樣能玩、「問老師」那一條消失、附上收掉；沒等到後段的占位消失；下課沒送成功就放回來', () => session(async (s, page) => {
  s.turn([board, interactive(), choices()]);
  await usable(page);
  s.turn([say('先看字'), write('t2', '<p>第二段</p>'), placeholder('soon')], { part: true });
  await page.waitForSelector(`${card('soon')} .wb-widget-pending`);
  await sleep(1200);
  await ask(page);
  await page.route('**/event', (r) => r.fulfill({ status: 500, body: '{}' }));
  await page.locator('.wb-end').click();
  await page.waitForFunction(() => document.querySelector('.wb-status').textContent === '送出失敗，請再試一次');
  assert.equal(await page.locator(`${card('soon')} .wb-widget-pending`).count(), 1);
  await page.unroute('**/event');
  await page.locator('.wb-end').click();
  await page.waitForSelector('body.is-ended');
  assert.equal(await page.locator(card('soon')).count(), 0);
  assert.equal(await page.locator('.wb-widget-foot').isVisible(), false);
  assert.equal(await chip(page).isVisible(), false);
  // 把圖往下捲，滑桿才不在上方的按鈕底下
  await page.mouse.move(400, 900);
  await page.mouse.wheel(0, -200);
  await sleep(100);
  await dragTo(page, 'a', 55);
  await page.reload();
  await page.waitForSelector('body.is-ended');
  assert.equal(await page.locator(card('soon')).count(), 0);
  await inside(page).locator('#va').waitFor();
}, { height: 1600 }));

test('T139b 只放了占位的新白板：下課時連白板和目錄一起拿掉；收尾回合寫到那塊時標題還在', () => session(async (s, page) => {
  s.turn([board, choices()]);
  await page.waitForSelector('.wb-choice');
  s.turn([placeholder('soon', { board: 'next', title: '下一塊' })], { part: true });
  await page.waitForSelector(`${card('soon')} .wb-widget-pending`);
  await page.locator('.wb-end').click();
  await page.waitForSelector('body.is-ended');
  assert.equal(await page.locator('.wb-space').count(), 1);
  assert.deepEqual(await page.locator('.wb-toc-list button').allTextContents(), ['Redis 架構']);
  await sleep(1200);
  const b = await page.locator(card('t')).boundingBox();
  assert.ok(b.x >= 240 && b.x < 1440 && b.y >= 0 && b.y < 900, `鏡頭回到還在的白板：${JSON.stringify(b)}`);
  s.turn([say('收尾'), write('end', '<p>重點</p>', 'next')], { final: true });
  await page.waitForSelector(card('end'));
  assert.equal(await page.locator('[data-board="next"] .wb-space-title').innerText(), '下一塊');
}));

test('T123b 老師的程式自己聽訊息也拿不到隔離框的識別碼', () => session(async (s, page) => {
  s.turn([interactive('w', { html: widgetHtml("window.seen = 0; addEventListener('message', () => { seen += 1; }, true);"), walk: STEPS }), choices()]);
  await page.waitForSelector('.wb-choice');
  await settled(page, { a: 80, b: 60 });
  assert.equal(await inside(page).locator('body').evaluate(() => window.seen), 0);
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

test('英文版 T13 觸控拖曳白板被瀏覽器中斷後，不用再按一下就恢復：選單會出現，互動圖也能調', () => session(async (s, page) => {
  s.turn([board, interactive(), choices()]);
  await usable(page);
  const at = await page.locator(card('t')).boundingBox();
  const touch = await page.context().newCDPSession(page);
  const from = { x: at.x + 200, y: at.y + 150 };
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] });
  await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x + 20, y: from.y + 12 }] });
  await page.waitForSelector('.wb-viewport.is-dragging');
  await touch.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
  await page.locator(card('t')).hover();
  await page.waitForSelector('.wb-bubble.is-open', { timeout: 2000 });
  await dragTo(page, 'a', 65);
}));
