// 側欄、題目、寬度、六種指令的測試共用：固定的內容、開側欄、打開複習包。
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { sleep, write } from '../helpers.mjs';
import { browser, rect, withoutRough } from '../browser.mjs';

export const intro = (id = 'a', html = '<p>資料都放在記憶體</p>') => write(id, html, 'redis_arch', 'Redis 架構');
export const recap = (id, html, board = 'redis_arch') => ({ do: 'note', id, board, place: 'recap', html });
export const sketch = (id = 'd') => ({ do: 'show', id, as: 'sketch', caption: '結構圖', board: 'redis_arch',
  svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300">'
    + '<rect x="20" y="20" width="360" height="260" fill="none" stroke="#2563A8" stroke-width="3"/></svg>' });

export const openSide = (page) => page.getByRole('button', { name: '打開側欄' });
export const closeSide = (page) => page.getByRole('button', { name: '收起側欄' });
/** 白板區：側欄右邊、放白板的那一塊。 */
export const stage = (page) => rect(page, '.wb-viewport');
/** 等選項出現、鏡頭停下來。 */
export const settled = async (page) => {
  await page.waitForSelector('.wb-choice');
  await sleep(1250);
};
/** 頁面沒有左右捲動。 */
export const assertNoSideScroll = async (page) =>
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.body.scrollWidth <= innerWidth),
  '沒有左右捲動');

/** 下課、匯出複習包，用檔案直接開；fn(page) 做檢查。 */
export async function openReview(s, fn, { width = 1440, height = 900, noRough = false } = {}) {
  const r = s.h.run(['export', s.dir]);
  assert.equal(r.status, 0, r.stderr);
  const context = await (await browser()).newContext({ locale: 'zh-TW', viewport: { width, height } });
  if (noRough) await withoutRough(context);
  try {
    const page = await context.newPage();
    await page.goto(`${pathToFileURL(r.stdout.trim()).href}?cps=1000&wcps=1000`);
    await fn(page);
  } finally {
    await context.close();
  }
}
