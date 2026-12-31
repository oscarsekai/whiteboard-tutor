// 互動圖測試共用：固定的測試用互動圖。不連任何外部服務。
import assert from 'node:assert/strict';
import { write } from './helpers.mjs';
import { liveSession } from './browser.mjs';

export const STATIC_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300">' +
  '<rect id="static-box" x="20" y="20" width="360" height="260" fill="none" stroke="#2563A8" stroke-width="3"/></svg>';

/** 兩個可以調的數值 a、b 與一個字串 mode；畫面上直接看得到結果。extra 是另外插進去的程式。 */
export const widgetHtml = (extra = '', markup = '') => `<div>a=<b id="va"></b> b=<b id="vb"></b> <i id="vm"></i></div>
<input id="a" type="range" min="0" max="100" step="1" value="10" aria-label="a">
<input id="b" type="range" min="0" max="100" step="1" value="20" aria-label="b">
<div id="bar" style="height:20px;background:#B4472A"></div>${markup}
<script>
const $ = (id) => document.getElementById(id);
let mode = '慢';
function show() {
  $('va').textContent = $('a').value; $('vb').textContent = $('b').value; $('vm').textContent = mode;
  $('bar').style.width = $('a').value + '%';
  board.report({ a: +$('a').value, b: +$('b').value, mode }, '甲 ' + $('a').value + '、乙 ' + $('b').value);
}
board.onSet((v) => { if ('a' in v) $('a').value = v.a; if ('b' in v) $('b').value = v.b; if ('mode' in v) mode = v.mode; show(); });
$('a').oninput = show; $('b').oninput = show;
${extra}
show();
</script>`;

export const interactive = (id = 'w', extra = {}) => ({
  do: 'show', id, as: 'play', html: widgetHtml(), height: 260, svg: STATIC_SVG, caption: '拖拖看甲和乙',
  board: 'redis_arch', title: 'Redis 架構', ...extra,
});
export const placeholder = (id = 'w', extra = {}) => ({
  do: 'show', as: 'play', soon: true, id, caption: '拖拖看甲和乙',
  board: 'redis_arch', title: 'Redis 架構', ...extra,
});
export const diagram = (id = 'w', extra = {}) => ({
  do: 'show', id, as: 'sketch', caption: '結構圖', svg: STATIC_SVG,
  board: 'redis_arch', title: 'Redis 架構', ...extra,
});

// ---- 白板頁與複習包 ----
export const card = (id = 'w') => `.wb-item[data-id="${id}"]`;
/** 隔離框裡面。 */
export const inside = (page, id = 'w') => page.frameLocator(`${card(id)} iframe`);
export const num = async (page, which, id = 'w') => Number(await inside(page, id).locator(`#v${which}`).textContent());
/** 等互動圖能操作：「問老師」可以按（複習包沒有這顆，用 inside 的內容等）。 */
export const usable = (page, id = 'w', timeout = 5000) => page.waitForSelector(`${card(id)} .wb-widget-ask:not([disabled])`, { timeout });
/** 把滑桿設到某個值，跟學習者拖動一樣會觸發 input 事件；先按一下框內，算碰過。 */
export async function dragTo(page, which, value, id = 'w') {
  const slider = inside(page, id).locator(`#${which}`);
  const b = await slider.boundingBox();
  // 滑桿的圓鈕寬約 16px，兩端各留半個
  await page.mouse.click(b.x + 8 + ((b.width - 16) * value) / 100, b.y + b.height / 2);
  const now = await num(page, which, id);
  if (Math.abs(now - value) > 3) throw new Error(`滑桿 ${which} 停在 ${now}，要 ${value}`);
  return now;
}
export const said = (page, text, timeout = 10000) =>
  page.waitForFunction((t) => document.querySelector('.wb-transcript').textContent === t, text, { timeout, polling: 10 });
export const ask = (page, id = 'w') => page.locator(`${card(id)} .wb-widget-ask`).click();
export const chip = (page) => page.locator('.wb-ask-chip');
/** 等到兩個數值都是想要的樣子。 */
export async function settled(page, want, id = 'w', timeout = 3000) {
  const until = Date.now() + timeout;
  for (;;) {
    const got = { a: await num(page, 'a', id), b: await num(page, 'b', id) };
    if (got.a === want.a && got.b === want.b) return;
    if (Date.now() > until) throw new Error(`要 ${JSON.stringify(want)}，停在 ${JSON.stringify(got)}`);
    await page.waitForTimeout(30);
  }
}

export const board = write('t', '<p>左邊的板書</p>', 'redis_arch', 'Redis 架構');
/** 兩步各設一個不同的數值。 */
export const STEPS = [{ set: { a: 80 }, words: '先看甲往上調會怎樣呢。' }, { set: { b: 60, mode: '快' }, words: '接著看乙往上調會怎樣。' }];
/** 開一堂課跑 fn(s, page)。測試會故意讓隔離框裡的程式丟「壞了」「晚了」；白板頁自己不能有錯。 */
export async function session(fn, opts = {}) {
  const s = await liveSession({ width: 1440, noRough: true, ...opts });
  try {
    await fn(s, s.page);
    assert.deepEqual(s.errors.filter((e) => !/壞了|晚了/.test(e.message)), []);
  } finally {
    await s.close();
  }
}
