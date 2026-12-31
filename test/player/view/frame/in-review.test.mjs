// 複習包裡的互動圖（T138）與 skill 文件（T140）。
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { makeHome, newLesson, choices, write, say, sendTurn, sleep, skillDir } from '../../../helpers.mjs';
import { browser, closeBrowser, liveSession, withoutRough } from '../../../browser.mjs';
import { until } from '../../../fake-teacher.mjs';
import { interactive, placeholder, widgetHtml, card, inside, num, usable, dragTo, said, settled, ask, chip,
  STEPS } from '../../../interactive-helpers.mjs';

after(closeBrowser);

/** 第一步講得久一點：老師慢慢移，電腦忙、點得慢的時候也還沒移到終點。 */
const SLOW_STEPS = [{ ...STEPS[0], words: '先看甲往上調會怎樣呢，慢慢來，一邊移一邊看這條長度有什麼變化。' }, STEPS[1]];

/** 做一堂課、匯出複習包，不開 server，直接用檔案開。 */
async function review(build, fn, query = '?cps=1000&wcps=1000') {
  const h = makeHome();
  const dir = newLesson(h);
  build((cmds, opts) => sendTurn(h, dir, cmds, opts));
  h.run(['end', dir]);
  const file = h.run(['export', dir]).stdout.trim();
  const context = await (await browser()).newContext({ locale: 'zh-TW', viewport: { width: 1440, height: 900 } });
  await withoutRough(context);
  try {
    const page = await context.newPage();
    await page.goto(pathToFileURL(file).href + query);
    await fn(page, fs.readFileSync(file, 'utf8'));
  } finally {
    await context.close();
  }
}

test('T138 複習包：互動圖自己動、一碰就停、能操作；沒有「問老師」與占位', () => review((turn) => {
  turn([write('t', '<p>板書</p>', 'redis_arch', 'Redis 架構'), choices()]);
  turn([say('先看字'), placeholder('w', { board: 'tune', title: '自己調調看' })], { part: true });
  turn([interactive('w', { walk: SLOW_STEPS, board: 'tune', title: undefined }), choices()]);
  turn([say('先看字'), placeholder('gone', { board: 'never', title: '沒做完' })], { part: true });
}, async (page) => {
  await said(page, SLOW_STEPS[0].words, 15000);
  assert.deepEqual(await page.locator('.wb-toc-list button').allTextContents(), ['Redis 架構', '自己調調看']);
  assert.equal(await page.locator('[data-board="tune"] .wb-space-title').innerText(), '自己調調看');
  await until(async () => await num(page, 'a') > 10, '互動圖自己動起來');
  await inside(page).locator('#va').click();
  await sleep(100);
  const a = await num(page, 'a');
  assert.ok(a > 10 && a < 80, `停在中間：${a}`);
  await page.waitForFunction(() => document.querySelectorAll('.wb-kc.is-read').length >= 2);
  await said(page, STEPS[1].words, 15000);
  await page.waitForSelector('body.is-ended', { timeout: 15000 });
  await settled(page, { a, b: 20 });
  await dragTo(page, 'b', 90);
  assert.equal(await page.locator('.wb-widget-foot').count(), 0);
  assert.equal(await page.locator('.wb-widget-pending').count(), 0);
  assert.equal(await page.locator(card('gone')).count(), 0);
}, '?cps=4&wcps=1000'));

test('T138b 複習包：快轉到後面的白板時停在老師的最後位置；壞掉的顯示靜態圖', () => review((turn) => {
  turn([say('一段很長很長很長很長的開場白。'), interactive('w', { walk: STEPS }), choices()]);
  turn([interactive('bad', { html: widgetHtml("throw new Error('壞了');") }), choices()]);
  turn([write('n', '<p>後面</p>', 'next', '後面的白板'), choices()]);
}, async (page) => {
  await page.locator('.wb-toc-list button').nth(1).click();
  await page.waitForSelector(card('n'));
  await settled(page, { a: 80, b: 60 });
  await page.waitForSelector(`${card('bad')} #static-box`);
  assert.match(await page.locator(`${card('bad')} figcaption`).innerText(), /（互動圖沒做成，先看靜態圖）$/);
}, '?cps=2&wcps=1000'));

const doc = (f) => fs.readFileSync(path.join(skillDir, f), 'utf8');

test('T140 文件：選圖表第一列是互動圖；寫出教學規則、數量、board 的兩個函式、占位', () => {
  const dsl = doc('references/whiteboard-dsl.md');
  const ref = doc('references/interactive.md');
  const md = doc('SKILL.md');
  assert.match(dsl, /\| 順序 \|[^\n]*\n\|[-|]+\|\n\| 1 \|[^\n]*某個數值變了，結果怎麼跟著變[^\n]*一步一步操作後，狀態怎麼變[^\n]*`play`/);
  assert.match(dsl, /用滿 3 個後跳過這一列/);
  assert.match(dsl, /兩個重點時[^\n]*另一個留到下一回合/);
  for (const text of [dsl, ref, md]) assert.match(text, /每回合最多 1 個[^\n]*每堂課最多 3 個/);
  for (const re of [/最多 3 個可以調的東西/, /字至少 16px/, /直接看到[^\n]*不能只是數字變/, /先在教案[^\n]*算好/, /寫明是假設/, /requestAnimationFrame[^\n]*迴圈/,
    /一律分兩段送/, /改寫已經有的互動圖也[^\n]*分兩段送，但前段不帶占位/, /先說出學習者調到的狀態，再針對那個狀態回答/, /`board\.onSet\(fn\)`/, /`board\.report\(values, state\)`/,
      /"soon":true/]) assert.match(ref, re);
  assert.match(md, /\| `interactive` \|[^\n]*先說出學習者調到的狀態/);
  assert.match(md, /references\/interactive\.md/);
});

test('T140b 文件裡的範例通過送出檢查，在白板頁上照 walk 操作、能調、能問，內容放得進框裡', async () => {
  const ref = doc('references/interactive.md');
  const block = (lang, has) =>
    [...ref.matchAll(new RegExp(`\`\`\`${lang}\\n([\\s\\S]*?)\n\\s*\`\`\``, 'g'))].map((m) => m[1]).find((x) => x.includes(has));
  const cmd = { ...JSON.parse(block('json', '"walk"')), html: block('html', '<script>'), svg: block('svg', '<svg') };
  const pending = JSON.parse(/`(\{[^`\n]*"soon":true[^`\n]*\})`/.exec(ref)[1]);
  const s = await liveSession({ width: 1440, height: 1000, query: '?cps=60&wcps=1000' });
  const { page } = s;
  try {
    s.turn([say('先看字'), pending], { part: true });
    s.turn([cmd, choices()]);
    await usable(page, 'threshold');
    await page.waitForSelector('.wb-choice', { timeout: 15000 });
    const frame = inside(page, 'threshold');
    await page.waitForFunction(() => !document.querySelector('.wb-drawing-badge'));
    await sleep(200);
    assert.equal(await frame.locator('#t').textContent(), '100 萬');
    assert.equal(await frame.locator('.dots i.r').count(), 16);
    const size = await frame.locator('body').evaluate(() => [document.scrollingElement.scrollHeight, innerHeight]);
    assert.ok(size[0] <= size[1], `內容 ${size[0]}，框 ${size[1]}`);
    await frame.locator('#r').fill('4');
    await frame.locator('#go').click();
    await page.waitForFunction(() => document.querySelector('.wb-widget-ask') !== null);
    await ask(page, 'threshold');
    assert.match(await chip(page).innerText(), /附上：門檻 1 萬；開首頁現場查 70 位；發一則不到 1 秒/);
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
    assert.deepEqual(s.errors, []);
  } finally {
    await s.close();
  }
});
