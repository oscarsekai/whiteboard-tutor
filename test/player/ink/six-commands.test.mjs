// 六種指令、四種圖、顏色與字型、同一個 id 換掉、占位換上：設計 T38、T39、T65–T67。
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { choices, commands, events, jsonl, sleep, say, write } from '../../helpers.mjs';
import { browser, closeBrowser, liveSession, recordTimeline, rect, written } from '../../browser.mjs';
import { card, interactive, placeholder, session, usable } from '../../interactive-helpers.mjs';
import { fakeImageService } from '../../fake-image.mjs';

after(closeBrowser);
const sketch = (id = 'd') => ({ do: 'show', id, as: 'sketch', caption: '結構圖', board: 'redis_arch',
  svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300">'
    + '<rect x="20" y="20" width="360" height="260" fill="none" stroke="#2563A8" stroke-width="3"/></svg>' });
const intro = (id = 'a', html = '<p>資料都放在記憶體</p>') => write(id, html, 'redis_arch', 'Redis 架構');

/** 下課、匯出複習包，用檔案直接開；fn(page) 做檢查。 */
async function openReview(s, fn, { width = 1440, height = 900 } = {}) {
  const r = s.h.run(['export', s.dir]);
  assert.equal(r.status, 0, r.stderr);
  const context = await (await browser()).newContext({ viewport: { width, height } });
  try {
    const page = await context.newPage();
    await page.goto(`${pathToFileURL(r.stdout.trim()).href}?cps=1000&wcps=1000`);
    await fn(page);
  } finally {
    await context.close();
  }
}

test('T38 六種指令：講稿、板書、圖、標記、選項都出現；rest 之後的內容晚那麼多秒', async () => {
  const s = await liveSession({ width: 1440 });
  try {
    const { page } = s;
    const at = await recordTimeline(page);
    s.turn([
      say('先看左邊'), intro('a', '<p>資料放在記憶體，讀得很快</p>'),
      { do: 'mark', on: 'a', words: '記憶體', with: 'marker', color: 'yellow' },
        { do: 'mark', on: 'a', words: '讀得很快', with: 'ring', color: 'red' },
      sketch(), write('b', '<p>停之前</p>'), { do: 'rest', seconds: 1.5 }, write('c', '<p>停之後</p>'), choices(['甲', '乙']),
    ]);
    await at('say', '先看左邊');
    const gap = await at('item', 'c') - await at('item', 'b');
    assert.ok(gap >= 1500 && gap <= 2100, `rest 1.5 秒：晚了 ${Math.round(gap)}ms`);
    await page.waitForSelector('.wb-choice');
    assert.equal(await page.locator('[data-id="a"] .wb-hl-yellow').innerText(), '記憶體');
    assert.equal(await page.locator('[data-id="a"] .wb-circ-target').innerText(), '讀得很快');
    assert.equal(await page.locator('[data-id="a"] .wb-ann path').count(), 1);
    assert.equal(await page.locator('[data-id="d"] svg').count(), 1);
    assert.deepEqual(await page.locator('.wb-choice-text').allInnerTexts(), ['甲', '乙']);
    assert.deepEqual(s.errors, []);
  } finally {
    await s.close();
  }
});

test('T39 四種圖都畫得出來：結構圖照順序邊講邊畫、函數圖、AI 插圖、互動圖能問老師，事件帶那張圖的三個欄位', async () => {
  const fake = await fakeImageService();
  try {
    await session(async (s, page) => {
      const at = await recordTimeline(page);
      const layered = { ...sketch('s'), title: 'Redis 架構', walk: [{ layer: '讀', words: '先看讀取這一層' }, { layer: '寫', words: '再看寫入那一層' }],
        svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300"><g data-layer="讀" id="read">'
          + '<rect x="20" y="20" width="150" height="80" fill="none" stroke="#2563A8"/></g><g data-layer="寫" id="save">'
          + '<rect x="220" y="20" width="150" height="80" fill="none" stroke="#B4472A"/></g></svg>' };
      s.turn([layered,
        { do: 'show', id: 'p', board: 'redis_arch', as: 'plot', caption: '延遲',
        plot: { xRange: [0, 4], yRange: [0, 16], curves: [{ expr: 'x^2', color: 'blue' }], points: [{ x: 2, y: 4, label: '現在' }] } },
        choices()]);
      assert.ok(await at('say', '先看讀取這一層') < await at('say', '再看寫入那一層'));
      await page.waitForSelector('.wb-choice');
      assert.deepEqual(
        await page.locator('[data-id="s"] svg [data-layer]')
        .evaluateAll((els) => els.map((e) => [e.dataset.layer, getComputedStyle(e).opacity])), [['讀', '1'], ['寫', '1']]);
      assert.deepEqual([await page.locator('[data-id="p"] .wb-curve').count(), await page.locator('[data-id="p"] .wb-point').count()],
        [1, 1]);
      s.turn([{ do: 'show', id: 'i', board: 'redis_arch', as: 'picture', describe: 'A sketch of a food court', caption: '美食街' },
        interactive('w'), choices()]);
      await page.waitForFunction(() => document.querySelector('[data-id="i"] img')?.naturalWidth > 0);
      await usable(page);
      await page.locator(`${card('w')} .wb-widget-ask`).click();
      await page.keyboard.type('為什麼？');
      await page.keyboard.press('Enter');
      for (let i = 0; i < 60 && events(s.dir).at(-1).type !== 'interactive'; i++) await sleep(50);
      assert.deepEqual(events(s.dir).at(-1).target, { board: 'redis_arch', id: 'w', excerpt: '拖拖看甲和乙' });
    }, { query: '?cps=30&wcps=1000',
      before: ({ h }) => { h.env.WHITEBOARD_TUTOR_IMAGE_ENDPOINT = fake.url; h.env.GEMINI_API_KEY = 'test-key'; } });
  } finally {
    await fake.close();
  }
});
/** 頁面上實際的顏色。 */
const colors = (page) => page.evaluate(() => {
  const of = (sel, prop) => getComputedStyle(document.querySelector(sel))[prop];
  return {
    紙: of('.wb-viewport', 'backgroundColor'), 側: of('.wb-side', 'backgroundColor'), 線: of('.wb-space-title', 'borderBottomColor'),
      墨: of('[data-id="a"]', 'color'),
    圈藍: of('[data-id="a"] .wb-ann path', 'stroke'), 圈紅: of('[data-id="b"] .wb-ann path', 'stroke'),
      字綠: of('[data-id="a"] span[style]', 'color'),
    黃: /rgb\(248, 207, 91\)/.test(of('.wb-hl-yellow', 'backgroundImage')),
      綠: /rgba\(46, 158, 107, 0\.28\)/.test(of('.wb-hl-green', 'backgroundImage')),
  };
});
const PALETTE = { 紙: 'rgb(251, 248, 240)', 側: 'rgb(244, 238, 224)', 線: 'rgb(227, 218, 198)', 墨: 'rgb(42, 49, 64)', 圈藍: 'rgb(37, 99, 168)',
  圈紅: 'rgb(180, 71, 42)', 字綠: 'rgb(59, 125, 79)', 黃: true, 綠: true };
/** 中英文手寫字實際用到的字型檔。 */
const handFonts = (page) => page.evaluate(async () => {
  await document.fonts.ready;
  const first = getComputedStyle(document.querySelector('[data-id="a"]')).fontFamily.split(',')[0].replaceAll(/["']/g, '').trim();
  return { first,
    loaded: [...new Set(
    [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replaceAll(/["']/g, ''))
    .filter((f) => !f.startsWith('KaTeX')))], latin: document.fonts.check(`30px ${first}`, 'Redis'),
    han: document.fonts.check(`30px ${first}`, '記憶體') };
});

test('T65 白板頁與複習包：背景、文字、白板三色、螢光筆是規定的值；中英文手寫字都是芫荽體', async () => {
  const s = await liveSession({ width: 1440 });
  try {
    const { page } = s;
    s.turn([
      intro('a', '<p>Redis 放在記憶體，<span style="color:#3B7D4F">讀得快</span></p>'), write('b', '<p>寫入比較慢</p>'),
      { do: 'mark', on: 'a', words: '記憶體', with: 'ring', color: 'blue' }, { do: 'mark', on: 'b', words: '比較慢', with: 'ring', color: 'red' },
      { do: 'mark', on: 'a', words: 'Redis', with: 'marker', color: 'yellow' },
        { do: 'mark', on: 'b', words: '寫入', with: 'marker', color: 'green' }, choices(),
    ]);
    const check = async (p, label) => {
      await p.waitForSelector('[data-id="b"] .wb-hl');
      await p.waitForSelector('[data-id="b"] .wb-ann path');
      assert.deepEqual(await colors(p), PALETTE, label);
      assert.deepEqual(await handFonts(p), { first: 'Iansui', loaded: ['Iansui'], latin: true, han: true }, label);
    };
    await check(page, '白板頁');
    s.h.run(['end', s.dir]);
    await openReview(s, (review) => check(review, '複習包'));
  } finally {
    await s.close();
  }
});

test('T66 同一個 id 換掉板書：在原位換，螢光筆和圈起來的都不見；重新整理後也一樣', async () => {
  const s = await liveSession({ width: 1440 });
  try {
    const { page } = s;
    s.turn([intro('a', '<p>單執行緒為什麼快</p>'), write('b', '<p>下面那塊</p>'),
      { do: 'mark', on: 'a', words: '單執行緒', with: 'marker', color: 'green' },
      { do: 'mark', on: 'a', words: '為什麼快', with: 'ring', color: 'blue' }, choices()]);
    await page.waitForSelector('[data-id="a"] .wb-ann path');
    await page.waitForSelector('.wb-choice');
    s.turn([write('a', '<p>單執行緒為什麼快：不用等鎖</p>'), choices()]);
    const check = async (label) => {
      await page.waitForFunction(() => document.querySelector('[data-id="a"]')?.textContent.includes('不用等鎖'));
      await written(page, '[data-id="a"]');
      assert.deepEqual(
        [await page.locator('.wb-hl').count(), await page.locator('.wb-ann').count(), await page.locator('.wb-circ-target').count()],
        [0, 0, 0], label);
      assert.deepEqual(await page.locator('.wb-main .wb-item').evaluateAll((els) => els.map((e) => e.dataset.id)), ['a', 'b'], label);
    };
    await check('換掉之後');
    await page.reload();
    await check('重新整理後');
  } finally {
    await s.close();
  }
});

test('T67 新白板先送占位：看到「正在做互動圖…」；後段沒換上只退後段、占位留著；補送後換成圖', () => session(async (s, page) => {
  s.turn([say('先看字'), placeholder('w')], { part: true });
  const pending = page.locator(`${card('w')} .wb-widget-pending`);
  await pending.waitFor();
  assert.equal(await pending.innerText(), '正在做互動圖…');
  assert.equal(await page.locator('.wb-space-title').innerText(), 'Redis 架構');
  const refused = s.h.run(['turn', s.dir, '-'], { input: jsonl([write('t', '<p>忘了換上</p>'), choices()]) });
  assert.notEqual(refused.status, 0);
  assert.match(refused.stderr, /占位 w 還沒換上/);
  await sleep(300);
  assert.equal(commands(s.dir).length, 2, '前段留著，後段沒有存');
  assert.equal(await pending.isVisible(), true);
  await page.reload();
  await pending.waitFor();
  s.turn([interactive('w'), choices()]);
  await usable(page);
  assert.equal(await pending.count(), 0);
  assert.equal(await page.locator(card('w')).count(), 1);
}));
