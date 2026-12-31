// 白板在各種寬度怎麼排：開關側欄、三欄縮小、兩欄、一欄。設計 T3 的各條。
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { choices, question, sleep, write } from '../../helpers.mjs';
import { browser, closeBrowser, liveSession, rect } from '../../browser.mjs';

after(closeBrowser);
const recap = (id, html, board = 'redis_arch') => ({ do: 'note', id, board, place: 'recap', html });
const sketch = (id = 'd') => ({ do: 'show', id, as: 'sketch', caption: '結構圖', board: 'redis_arch',
  svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300">'
    + '<rect x="20" y="20" width="360" height="260" fill="none" stroke="#2563A8" stroke-width="3"/></svg>' });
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

for (const width of [1440, 1280]) {
  test(`T3 ${width} 寬開關側欄：板書和圖都沒被切到，仍在白板區的中間`, async () => {
    const s = await liveSession({ width });
    try {
      const { page } = s;
      s.turn([intro(), sketch(), choices()]);
      await settled(page);
      const check = async (label) => {
        const [area, a, d] = [await stage(page), await rect(page, '[data-id="a"]'), await rect(page, '[data-id="d"]')];
        assert.ok(a.left >= area.left && d.right <= area.right, `${label}：沒被切到 ${JSON.stringify({ area, a, d })}`);
        assert.ok(Math.abs((a.left + d.right) / 2 - (area.left + area.right) / 2) <= 2, `${label}：在中間`);
        assert.equal(await page.locator('.wb-zoom-pct').innerText(), '100%', label);
      };
      await check('一開始');
      await closeSide(page).click();
      await check('收起');
      await openSide(page).click();
      await check('再打開');
    } finally {
      await s.close();
    }
  });
}

test('T3b 學習者自己移開之後開關側欄：畫面中央的內容留在中央', async () => {
  const s = await liveSession({ width: 1440 });
  try {
    const { page } = s;
    s.turn([intro(), sketch(), choices()]);
    await settled(page);
    await page.mouse.move(1300, 650);
    await page.mouse.wheel(150, 60);
    await sleep(150);
    const offset = async () => { const [area, a] = [await stage(page), await rect(page, '[data-id="a"]')];
      return [Math.round(a.left - (area.left + area.right) / 2), Math.round(a.top)]; };
    const before = await offset();
    await closeSide(page).click();
    assert.deepEqual(await offset(), before);
    await openSide(page).click();
    assert.deepEqual(await offset(), before);
  } finally {
    await s.close();
  }
});

/** 板書、圖、題目都在白板區裡，板書加圖在中間。 */
async function assertFits(page, label) {
  const [area, a, d, q] = [await stage(page), await rect(page, '[data-id="a"]'), await rect(page, '[data-id="d"]'),
    await rect(page, '[data-id="q"]')];
  const where = `${label} ${JSON.stringify({ area, a, d, q })}`;
  assert.ok(a.left >= area.left && d.right <= area.right && q.left >= area.left && q.right <= area.right, `${where}：沒被切到`);
  assert.ok(Math.abs((a.left + d.right) / 2 - (area.left + area.right) / 2) <= 2, `${where}：在中間`);
}
const LONG = '<p>資料都已經在記憶體裡。假設磁碟的讀取速度變慢，一個普通的讀取指令，學習者會覺得怎樣？</p>';

for (const [how, wheel] of [['沒動過', null], ['自己上下捲過', [3, 40]], ['自己左右移開過', [300, 40]]]) {
  test(`T3c 開著頁面縮放視窗（${how}）：板書、圖、題目跟著重新對位，都沒被切到；拉寬回到 100%`, async () => {
    const s = await liveSession({ width: 1556 });
    try {
      const { page } = s;
      s.turn([intro(), sketch(), question('q', LONG), choices(['甲', '乙'], 'quiz')]);
      await settled(page);
      if (wheel) {
        await page.mouse.move(700, 300);
        await page.mouse.wheel(...wheel);
      }
      for (const width of [1390, 1258, 1100, 900, 1556]) {
        await page.setViewportSize({ width, height: 900 });
        await sleep(200);
        await assertFits(page, `${width}`);
      }
      assert.equal(await page.locator('.wb-zoom-pct').innerText(), '100%');
    } finally {
      await s.close();
    }
  });
}

test('T3e 有今日重點：三欄一起縮進畫面，左右滑過也一樣；自己放大過的跟著視窗同比例縮', async () => {
  const s = await liveSession({ width: 1800 });
  try {
    const { page } = s;
    s.turn([intro(), sketch(), recap('r', '<h3>今日重點</h3><ol><li>斷電和記憶體滿了怎麼辦</li></ol>'), question('q', LONG), choices(['甲', '乙'], 'quiz')]);
    await settled(page);
    await page.mouse.move(700, 300);
    await page.mouse.wheel(150, 20);
    for (const width of [1700, 1457, 1300]) {
      await page.setViewportSize({ width, height: 900 });
      await sleep(200);
      const [area, a, r] = [await stage(page), await rect(page, '[data-id="a"]'), await rect(page, '.wb-notes')];
      assert.ok(a.left >= area.left && r.right <= area.right, `${width}：三欄都在 ${JSON.stringify({ area, a, r })}`);
    }
    await page.setViewportSize({ width: 1800, height: 900 });
    await page.getByRole('button', { name: '放大' }).click();
    const pct = async () => parseInt(await page.locator('.wb-zoom-pct').innerText(), 10);
    const big = await pct();
    await page.setViewportSize({ width: 1457, height: 900 });
    await sleep(200);
    assert.ok(await pct() < big - 10, `放大過也跟著縮：${big} → ${await pct()}`);
  } finally {
    await s.close();
  }
});

test('T3d 窄到兩欄看不清楚：一次看一欄，長題目換行、不超出白板區；收起側欄放得下兩欄就一起看', async () => {
  const s = await liveSession({ width: 850 });
  try {
    const { page } = s;
    s.turn([intro(), sketch(), question('q', LONG), choices(['甲', '乙'], 'quiz')]);
    await settled(page);
    for (const width of [850, 700]) {
      await page.setViewportSize({ width, height: 900 });
      await sleep(200);
      const [area, q] = [await stage(page), await rect(page, '[data-id="q"]')];
      assert.ok(q.left >= area.left && q.right <= area.right, `${width}：${JSON.stringify({ area, q })}`);
    }
    await page.setViewportSize({ width: 700, height: 900 });
    await closeSide(page).click();
    await assertFits(page, '收起側欄');
  } finally {
    await s.close();
  }
});

/** 每一項在白板區裡的左右都沒被切到；回傳各項的方框。 */
async function assertUncut(page, ids, label) {
  const area = await stage(page);
  const boxes = {};
  for (const id of ids) {
    boxes[id] = await rect(page, `[data-id="${id}"]`);
    assert.ok(boxes[id].left >= area.left - 0.5 && boxes[id].right <= area.right + 0.5,
      `${label} ${id} 沒被切到：${JSON.stringify({ area, box: boxes[id] })}`);
  }
  return boxes;
}
const NARROW_TURN = [intro(), sketch(), question('q', LONG), recap('r', '<h3>今日重點</h3><ol><li>斷電和記憶體滿了怎麼辦</li></ol>'),
  choices(['甲', '乙'], 'quiz')];

test('T3f 三欄放不下：今日重點移到標題下面；再窄就今日重點、板書、圖、題目由上往下排成一欄；任何寬度左右都不裁掉，拉寬又排回三欄', async () => {
  const s = await liveSession({ width: 1500 });
  try {
    const { page } = s;
    s.turn(NARROW_TURN);
    await settled(page);
    s.turn([write('b', '<p>第二回合的板書</p>'), sketch('d2'), choices()]);
    await page.waitForSelector('[data-id="d2"]');
    await settled(page);
    await page.mouse.move(700, 300);
    await page.mouse.wheel(150, -200);
    for (const width of [1200, 1000, 870, 850, 760, 700, 641, 640, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await sleep(250);
      const at = await assertUncut(page, ['a', 'd', 'q', 'b', 'd2', 'r'], `${width}`);
      const order = width >= 870 ? ['r', 'a', 'q', 'b'] : ['r', 'a', 'd', 'q', 'b', 'd2'];
      for (let i = 1; i < order.length; i++) assert.ok(at[order[i]].top >= at[order[i - 1]].bottom,
        `${width}：${order[i]} 在 ${order[i - 1]} 下面 ${JSON.stringify(at)}`);
      if (width >= 870) assert.ok(at.d.left >= at.a.right && at.r.bottom <= at.d.top, `${width}：圖在板書右邊、今日重點在圖上面`);
      await assertNoSideScroll(page);
    }
    await page.setViewportSize({ width: 1500, height: 900 });
    await sleep(250);
    const at = await assertUncut(page, ['a', 'd', 'q', 'b', 'd2', 'r'], '拉寬');
    assert.ok(at.d.left >= at.a.right && at.r.left >= at.d.right, '又是三欄');
  } finally {
    await s.close();
  }
});

test('T3g 一欄排法：直接用窄視窗開、重新整理、複習包都一樣；圖點得到，標記跟著字走', async () => {
  const s = await liveSession({ width: 850 });
  try {
    const { page } = s;
    s.turn([...NARROW_TURN.slice(0, 1), { do: 'mark', on: 'a', words: '記憶體', with: 'ring', color: 'red' }, ...NARROW_TURN.slice(1)]);
    const check = async (p, label) => {
      await settled(p);
      const at = await assertUncut(p, ['a', 'd', 'q', 'r'], label);
      assert.ok(at.d.top >= at.a.bottom && at.q.top >= at.d.bottom && at.a.top >= at.r.bottom, `${label}：由上往下 ${JSON.stringify(at)}`);
      const [ring, words] = [await rect(p, '[data-id="a"] .wb-ann path'), await rect(p, '[data-id="a"] .wb-circ-target')];
      assert.ok(Math.abs((ring.left + ring.right) / 2 - (words.left + words.right) / 2) <= 12,
        `${label}：圈在字上 ${JSON.stringify({ ring, words })}`);
    };
    await check(page, '白板頁');
    await page.locator('.wb-toc-list button').first().click();
    await sleep(1200);
    const d = await rect(page, '[data-id="d"]');
    const hit = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('.wb-item')?.dataset.id,
      [(d.left + d.right) / 2, d.top + 30]);
    assert.equal(hit, 'd', '圖沒有被板書欄蓋住');
    await page.reload();
    await check(page, '重新整理');
    await openReview(s, (review) => check(review, '複習包'), { width: 850 });
  } finally {
    await s.close();
  }
});
