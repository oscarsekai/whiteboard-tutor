// 側欄：開關、白板目錄、查證來源。設計 T1、T2、T4（終端機的白板頁與複習包）。
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { choices, sleep, write } from '../../helpers.mjs';
import { browser, closeBrowser, liveSession, rect, sideItems } from '../../browser.mjs';

after(closeBrowser);
const intro = (id = 'a', html = '<p>資料都放在記憶體</p>') => write(id, html, 'redis_arch', 'Redis 架構');
const openSide = (page) => page.getByRole('button', { name: '打開側欄' });
const closeSide = (page) => page.getByRole('button', { name: '收起側欄' });
/** 白板區：側欄右邊、放白板的那一塊。 */
const stage = (page) => rect(page, '.wb-viewport');
/** 等選項出現、鏡頭停下來。 */
const settled = async (page) => {
  await page.waitForSelector('.wb-choice');
  await sleep(1250);
};
/** 頁面沒有左右捲動。 */
const assertNoSideScroll = async (page) =>
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.body.scrollWidth <= innerWidth),
  '沒有左右捲動');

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

test('T1 第一次打開：641 以上側欄是開的、把白板往右推；640 以下是收起的，打開時蓋在白板上，每次都從收起開始', async () => {
  for (const [width, open] of [[1280, true], [641, true], [640, false], [390, false]]) {
    const s = await liveSession({ width });
    try {
      const { page } = s;
      assert.equal(await closeSide(page).count(), open ? 1 : 0, `${width}：一開始${open ? '打開' : '收起'}`);
      assert.equal(await page.locator('.wb-side').isVisible(), open, `${width}`);
      assert.equal((await stage(page)).left, open ? 240 : 0, `${width}：白板區的左緣`);
      if (open) continue;
      await openSide(page).click();
      const side = await rect(page, '.wb-side');
      assert.deepEqual([side.left, side.right, (await stage(page)).left], [0, 240, 0], `${width}：蓋在白板上，白板不動`);
      const over = await page.evaluate(() => document.elementFromPoint(120, 400).closest('.wb-side') !== null);
      assert.ok(over, '側欄在白板上面');
      await assertNoSideScroll(page);
      await page.reload();
      await openSide(page).waitFor();
      assert.equal(await page.locator('.wb-side').isVisible(), false, `${width}：手機不記，重新整理又是收起`);
    } finally {
      await s.close();
    }
  }
});

test('T1b 手機寬度打開側欄：按目錄的一塊或旁邊的白板就收起', async () => {
  const s = await liveSession({ width: 390, height: 844 });
  try {
    const { page } = s;
    s.turn([intro(), choices()]);
    await settled(page);
    await openSide(page).click();
    await page.locator('.wb-toc-list button', { hasText: 'Redis 架構' }).click();
    await openSide(page).waitFor();
    await openSide(page).click();
    await page.mouse.click(330, 400);
    await openSide(page).waitFor();
    assert.equal(await page.locator('.wb-bubble.is-open').count(), 0, '收起側欄的那一下不算點板書');
  } finally {
    await s.close();
  }
});

test('T2 收起或打開之後重新整理：維持上次的選擇；收起時裡面的項目按不到', async () => {
  const s = await liveSession({ width: 1280 });
  try {
    const { page } = s;
    s.turn([intro(), choices()]);
    await settled(page);
    await closeSide(page).click();
    await page.reload();
    await openSide(page).waitFor();
    assert.equal((await stage(page)).left, 0);
    assert.deepEqual(await sideItems(page), []);
    assert.equal(await page.locator('.wb-side').evaluate((el) => el.inert), true, '鍵盤也走不進去');
    await openSide(page).click();
    await page.reload();
    await closeSide(page).waitFor();
    assert.equal((await stage(page)).left, 240);
  } finally {
    await s.close();
  }
});

test('T4 終端機的白板頁與複習包：側欄只有白板目錄，複習包有查證紀錄時多查證來源；按目錄的一塊移到那塊', async () => {
  const s = await liveSession({ width: 1440 });
  try {
    const { page } = s;
    s.turn([intro(), choices()]);
    s.turn([write('b', '<p>一個收銀台</p>', 'food', '美食街'), choices()]);
    await page.waitForSelector('[data-id="b"]');
    await settled(page);
    assert.deepEqual(await sideItems(page), ['這堂課的白板', 'Redis 架構', '美食街']);
    /** 這塊白板的板書在畫面上看得到。 */
    const inView = async (p, id) => { const [area, r] = [await stage(p), await rect(p, `[data-id="${id}"]`)];
      return r.left >= area.left && r.right <= area.right && r.top >= 0 && r.bottom <= area.bottom; };
    assert.deepEqual([await inView(page, 'a'), await inView(page, 'b')], [false, true]);
    await page.locator('.wb-toc-list button', { hasText: 'Redis 架構' }).click();
    await sleep(1200);
    assert.deepEqual([await inView(page, 'a'), await inView(page, 'b')], [true, false]);

    s.h.run(['end', s.dir]);
    await openReview(s, async (review) => {
      await review.waitForSelector('body.is-ended');
      assert.deepEqual(await sideItems(review), ['這堂課的白板', 'Redis 架構', '美食街'], '沒有查證紀錄');
      await review.locator('.wb-toc-list button', { hasText: 'Redis 架構' }).click();
      await sleep(1200);
      assert.equal(await inView(review, 'a'), true);
    });
  } finally {
    await s.close();
  }
});

test('T4b 複習包有查證紀錄：側欄多一項查證來源，按了在下面列出網址', async () => {
  const s = await liveSession({ width: 1440 });
  try {
    s.turn([intro(), choices()]);
    s.h.run(['end', s.dir]);
    const { newHome } = await import('../../../server/library/home-record.ts');
    fs.writeFileSync(path.join(s.dir, 'home.json'),
      JSON.stringify(newHome({ phase: 'done', verified: 'verified', webSources: ['https://redis.io/docs/'] })));
    await openReview(s, async (review) => {
      await review.waitForSelector('body.is-ended');
      assert.deepEqual(await sideItems(review), ['這堂課的白板', 'Redis 架構', '這堂課', '查證來源 1']);
      await review.getByRole('button', { name: '查證來源 1' }).click();
      assert.deepEqual(await sideItems(review), ['這堂課的白板', 'Redis 架構', '這堂課', '查證來源 1', 'https://redis.io/docs/']);
    });
    await s.page.reload();
    await s.page.waitForSelector('[data-id="a"]');
    assert.deepEqual(await sideItems(s.page), ['這堂課的白板', 'Redis 架構'], '終端機的白板頁不顯示查證來源');
  } finally {
    await s.close();
  }
});
