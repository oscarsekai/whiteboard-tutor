// 互動圖與白板：滾動與拖曳、提問選單、位置留著（T135–T137）、下課（T139）。
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { choices, write, say, sleep } from '../../../helpers.mjs';
import { closeBrowser } from '../../../browser.mjs';
import { interactive, placeholder, widgetHtml, card, inside, num, usable, dragTo, settled, ask, chip, STEPS, board,
  session } from '../../../interactive-helpers.mjs';

after(closeBrowser);

test('T135 在互動圖上滾動捲白板、ctrl 滾動縮放、拖曳經過不中斷；比框高的先捲內容；方向鍵歸滑桿', () => session(async (s, page) => {
  const tall = widgetHtml('', '<div style="height:400px"></div><p id="end">底</p>');
  s.turn([interactive('w'), interactive('w', { html: tall, walk: [{ set: { b: 50 }, words: '這一句講解要講得久一點才行。' }] }), choices()]);
  await usable(page);
  await sleep(1200);
  const cam = () =>
    page.evaluate(() => { const m = new DOMMatrix(getComputedStyle(document.querySelector('.wb-world')).transform);
    return { x: m.e, y: m.f, s: m.a }; });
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
  const anchor = async () => { const b = await page.locator(`${card()} iframe`).boundingBox();
    return [b.x + b.width / 2, b.y + b.height / 2]; };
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
  s.turn([interactive('w', { html: widgetHtml("window.seen = 0; addEventListener('message', () => { seen += 1; }, true);"), walk: STEPS }),
    choices()]);
  await page.waitForSelector('.wb-choice');
  await settled(page, { a: 80, b: 60 });
  assert.equal(await inside(page).locator('body').evaluate(() => window.seen), 0);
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
