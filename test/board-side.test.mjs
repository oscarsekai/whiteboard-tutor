// 側欄、題目自成一段、顏色與字型、六種指令、占位換上：設計 T1–T8、T38、T39、T65–T67（終端機的白板頁與複習包）。
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { choices, commands, events, jsonl, question, sleep, say, write } from './helpers.mjs';
import { assertQuestion, browser, closeBrowser, liveSession, recordTimeline, rect, sideItems, written } from './browser.mjs';
import { card, interactive, placeholder, session, usable } from './interactive-helpers.mjs';
import { fakeImageService } from './fake-image.mjs';

after(closeBrowser);

const recap = (id, html, board = 'redis_arch') => ({ do: 'note', id, board, place: 'recap', html });
const sketch = (id = 'd') => ({ do: 'show', id, as: 'sketch', caption: '結構圖', board: 'redis_arch',
  svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300"><rect x="20" y="20" width="360" height="260" fill="none" stroke="#2563A8" stroke-width="3"/></svg>' });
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
const assertNoSideScroll = async (page) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.body.scrollWidth <= innerWidth), '沒有左右捲動');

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
    const offset = async () => { const [area, a] = [await stage(page), await rect(page, '[data-id="a"]')]; return [Math.round(a.left - (area.left + area.right) / 2), Math.round(a.top)]; };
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
  const [area, a, d, q] = [await stage(page), await rect(page, '[data-id="a"]'), await rect(page, '[data-id="d"]'), await rect(page, '[data-id="q"]')];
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
    assert.ok(boxes[id].left >= area.left - 0.5 && boxes[id].right <= area.right + 0.5, `${label} ${id} 沒被切到：${JSON.stringify({ area, box: boxes[id] })}`);
  }
  return boxes;
}
const NARROW_TURN = [intro(), sketch(), question('q', LONG), recap('r', '<h3>今日重點</h3><ol><li>斷電和記憶體滿了怎麼辦</li></ol>'), choices(['甲', '乙'], 'quiz')];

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
      for (let i = 1; i < order.length; i++) assert.ok(at[order[i]].top >= at[order[i - 1]].bottom, `${width}：${order[i]} 在 ${order[i - 1]} 下面 ${JSON.stringify(at)}`);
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
      assert.ok(Math.abs((ring.left + ring.right) / 2 - (words.left + words.right) / 2) <= 12, `${label}：圈在字上 ${JSON.stringify({ ring, words })}`);
    };
    await check(page, '白板頁');
    await page.locator('.wb-toc-list button').first().click();
    await sleep(1200);
    const d = await rect(page, '[data-id="d"]');
    const hit = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('.wb-item')?.dataset.id, [(d.left + d.right) / 2, d.top + 30]);
    assert.equal(hit, 'd', '圖沒有被板書欄蓋住');
    await page.reload();
    await check(page, '重新整理');
    await openReview(s, (review) => check(review, '複習包'), { width: 850 });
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
    const inView = async (p, id) => { const [area, r] = [await stage(p), await rect(p, `[data-id="${id}"]`)]; return r.left >= area.left && r.right <= area.right && r.top >= 0 && r.bottom <= area.bottom; };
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

test('T5、T7 以考題結尾：題目在這回合的板書和圖下面，上面有虛線，跟兩欄一樣寬；沒有圖、只有題目的回合也一樣；複習包的排法相同', async () => {
  const s = await liveSession({ width: 1440 });
  try {
    const { page } = s;
    s.turn([intro('a', '<p>一行</p>'), sketch('d1'), question('q1', '<p>哪一個比較快？</p>'), recap('r', '<h3>今日重點</h3>'), choices(['甲', '乙'], 'quiz')]);
    await page.waitForSelector('[data-id="q1"]');
    s.turn([write('b', '<p>第二回合</p><p>第二行</p>'), question('q2', '<p>再一題</p>'), choices(['丙', '丁'], 'quiz')]);
    await page.waitForSelector('[data-id="q2"]');
    s.turn([say('不寫別的'), question('q3', '<p>寫下你的想法</p>'), choices(['先給我提示'], 'write')]);
    await page.waitForSelector('[data-id="q3"]');
    s.turn([write('c', '<p>下一回合</p>'), sketch('d2'), choices()]);
    await page.waitForSelector('[data-id="d2"]');
    await settled(page);
    const check = async (p, label) => {
      await assertQuestion(p, 'q1', ['a', 'd1'], `${label}有圖`);
      await assertQuestion(p, 'q2', ['b', 'q1'], `${label}沒有圖`);
      await assertQuestion(p, 'q3', ['q2'], `${label}只有題目`);
      const [q3, c, d2] = [await rect(p, '[data-id="q3"]'), await rect(p, '[data-id="c"]'), await rect(p, '[data-id="d2"]')];
      assert.ok(c.top >= q3.bottom && d2.top >= q3.bottom, `${label}下一回合排在題目下面`);
      assert.ok(Math.abs(await p.locator('.wb-notes').first().evaluate((el) => el.offsetWidth) - 360) <= 1, `${label}今日重點欄寬 360`);
    };
    await check(page, '白板頁：');
    s.h.run(['end', s.dir]);
    await openReview(s, async (review) => {
      await review.getByRole('button', { name: '全部顯示' }).click();
      await review.waitForSelector('[data-id="d2"]');
      await sleep(1250);
      await check(review, '複習包：');
    });
  } finally {
    await s.close();
  }
});

test('T6 手機寬度出題：題目跟畫面同寬、選項不超出畫面，沒有左右捲動；複習包也一樣', async () => {
  const s = await liveSession({ width: 390, height: 844 });
  try {
    const { page } = s;
    s.turn([intro(), sketch(), question('q', '<p>短網址服務每秒要處理一萬次讀取，資料放在哪裡比較合適？</p>'), choices(['全部放在記憶體，資料庫只留一份備份', '每次都去資料庫讀，確定拿到最新的'], 'quiz')]);
    await settled(page);
    const check = async (p, label) => {
      for (const sel of ['[data-id="q"]', '.wb-dock', '.wb-choice >> nth=0', '.wb-choice >> nth=1']) {
        const r = await rect(p, sel);
        assert.ok(r.left >= 0 && r.right <= 390, `${label} ${sel}：${JSON.stringify(r)}`);
      }
      const q = await rect(p, '[data-id="q"]');
      assert.ok(q.width >= 390 - 2 * 14, `${label}：題目跟畫面同寬 ${q.width}`);
      const [top, bottom] = [(await rect(p, '.wb-top-right')).bottom, (await rect(p, '.wb-dock')).top];
      assert.ok(q.top >= top && q.bottom <= bottom, `${label}：題目看得到 ${JSON.stringify({ q, top, bottom })}`);
      await assertNoSideScroll(p);
    };
    await check(page, '白板頁');
    await openReview(s, async (review) => {
      await settled(review);
      await check(review, '複習包');
    }, { width: 390, height: 844 });
  } finally {
    await s.close();
  }
});

test('T6b 題目後面才第一次寫今日重點：重點寫的時候看得到，選項出現後鏡頭回到題目；重新整理、複習包也一樣；學習者自己移開的不拉回來', async () => {
  const turn = [intro(), sketch(), question('q', '<p>資料放在哪裡比較合適？</p>'), recap('r', '<h3>今日重點</h3><ol><li>放記憶體</li></ol>'), choices(['記憶體', '資料庫'], 'quiz')];
  for (const [width, height] of [[1440, 900], [1280, 800], [390, 844]]) {
    const s = await liveSession({ width, height });
    try {
      const { page } = s;
      const visible = async (p, label) => {
        await settled(p);
        const [area, q, top, bottom] = [await stage(p), await rect(p, '[data-id="q"]'), (await rect(p, '.wb-top-right')).bottom, (await rect(p, '.wb-dock')).top];
        assert.ok(q.left >= area.left && q.right <= area.right && q.top >= top && q.bottom <= bottom, `${width} ${label}：${JSON.stringify({ area, q, top, bottom })}`);
      };
      s.turn(turn);
      await visible(page, '白板頁');
      await page.reload();
      await visible(page, '重新整理');
      await openReview(s, (review) => visible(review, '複習包'), { width, height });
    } finally {
      await s.close();
    }
  }
  const s = await liveSession({ width: 1440, query: '?cps=2&wcps=1000' });
  try {
    const { page } = s;
    s.turn([...turn.slice(0, -1), say('先看完重點再回答喔'), turn.at(-1)]);
    await page.waitForSelector('[data-id="r"]');
    await sleep(1250);
    const [area, r] = [await stage(page), await rect(page, '[data-id="r"]')];
    assert.ok(r.left >= area.left && r.right <= area.right, '重點寫的時候看得到');
    await page.mouse.move(700, 300);
    await page.mouse.wheel(0, 40);
    const camera = () => page.locator('.wb-world').evaluate((el) => el.style.transform);
    const mine = await camera();
    await settled(page);
    assert.equal(await camera(), mine, '自己移開的不拉回來');
  } finally {
    await s.close();
  }
});

test('T38 六種指令：講稿、板書、圖、標記、選項都出現；rest 之後的內容晚那麼多秒', async () => {
  const s = await liveSession({ width: 1440 });
  try {
    const { page } = s;
    const at = await recordTimeline(page);
    s.turn([
      say('先看左邊'), intro('a', '<p>資料放在記憶體，讀得很快</p>'),
      { do: 'mark', on: 'a', words: '記憶體', with: 'marker', color: 'yellow' }, { do: 'mark', on: 'a', words: '讀得很快', with: 'ring', color: 'red' },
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
        svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300"><g data-layer="讀" id="read"><rect x="20" y="20" width="150" height="80" fill="none" stroke="#2563A8"/></g><g data-layer="寫" id="save"><rect x="220" y="20" width="150" height="80" fill="none" stroke="#B4472A"/></g></svg>' };
      s.turn([layered, { do: 'show', id: 'p', board: 'redis_arch', as: 'plot', caption: '延遲', plot: { xRange: [0, 4], yRange: [0, 16], curves: [{ expr: 'x^2', color: 'blue' }], points: [{ x: 2, y: 4, label: '現在' }] } }, choices()]);
      assert.ok(await at('say', '先看讀取這一層') < await at('say', '再看寫入那一層'));
      await page.waitForSelector('.wb-choice');
      assert.deepEqual(await page.locator('[data-id="s"] svg [data-layer]').evaluateAll((els) => els.map((e) => [e.dataset.layer, getComputedStyle(e).opacity])), [['讀', '1'], ['寫', '1']]);
      assert.deepEqual([await page.locator('[data-id="p"] .wb-curve').count(), await page.locator('[data-id="p"] .wb-point').count()], [1, 1]);
      s.turn([{ do: 'show', id: 'i', board: 'redis_arch', as: 'picture', describe: 'A sketch of a food court', caption: '美食街' }, interactive('w'), choices()]);
      await page.waitForFunction(() => document.querySelector('[data-id="i"] img')?.naturalWidth > 0);
      await usable(page);
      await page.locator(`${card('w')} .wb-widget-ask`).click();
      await page.keyboard.type('為什麼？');
      await page.keyboard.press('Enter');
      for (let i = 0; i < 60 && events(s.dir).at(-1).type !== 'interactive'; i++) await sleep(50);
      assert.deepEqual(events(s.dir).at(-1).target, { board: 'redis_arch', id: 'w', excerpt: '拖拖看甲和乙' });
    }, { query: '?cps=30&wcps=1000', before: ({ h }) => { h.env.WHITEBOARD_TUTOR_IMAGE_ENDPOINT = fake.url; h.env.GEMINI_API_KEY = 'test-key'; } });
  } finally {
    await fake.close();
  }
});

/** 頁面上實際的顏色。 */
const colors = (page) => page.evaluate(() => {
  const of = (sel, prop) => getComputedStyle(document.querySelector(sel))[prop];
  return {
    紙: of('.wb-viewport', 'backgroundColor'), 側: of('.wb-side', 'backgroundColor'), 線: of('.wb-space-title', 'borderBottomColor'), 墨: of('[data-id="a"]', 'color'),
    圈藍: of('[data-id="a"] .wb-ann path', 'stroke'), 圈紅: of('[data-id="b"] .wb-ann path', 'stroke'), 字綠: of('[data-id="a"] span[style]', 'color'),
    黃: /rgb\(248, 207, 91\)/.test(of('.wb-hl-yellow', 'backgroundImage')), 綠: /rgba\(46, 158, 107, 0\.28\)/.test(of('.wb-hl-green', 'backgroundImage')),
  };
});
const PALETTE = { 紙: 'rgb(251, 248, 240)', 側: 'rgb(244, 238, 224)', 線: 'rgb(227, 218, 198)', 墨: 'rgb(42, 49, 64)', 圈藍: 'rgb(37, 99, 168)', 圈紅: 'rgb(180, 71, 42)', 字綠: 'rgb(59, 125, 79)', 黃: true, 綠: true };
/** 中英文手寫字實際用到的字型檔。 */
const handFonts = (page) => page.evaluate(async () => {
  await document.fonts.ready;
  const first = getComputedStyle(document.querySelector('[data-id="a"]')).fontFamily.split(',')[0].replaceAll(/["']/g, '').trim();
  return { first, loaded: [...new Set([...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replaceAll(/["']/g, '')).filter((f) => !f.startsWith('KaTeX')))], latin: document.fonts.check(`30px ${first}`, 'Redis'), han: document.fonts.check(`30px ${first}`, '記憶體') };
});

test('T65 白板頁與複習包：背景、文字、白板三色、螢光筆是規定的值；中英文手寫字都是芫荽體', async () => {
  const s = await liveSession({ width: 1440 });
  try {
    const { page } = s;
    s.turn([
      intro('a', '<p>Redis 放在記憶體，<span style="color:#3B7D4F">讀得快</span></p>'), write('b', '<p>寫入比較慢</p>'),
      { do: 'mark', on: 'a', words: '記憶體', with: 'ring', color: 'blue' }, { do: 'mark', on: 'b', words: '比較慢', with: 'ring', color: 'red' },
      { do: 'mark', on: 'a', words: 'Redis', with: 'marker', color: 'yellow' }, { do: 'mark', on: 'b', words: '寫入', with: 'marker', color: 'green' }, choices(),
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
    s.turn([intro('a', '<p>單執行緒為什麼快</p>'), write('b', '<p>下面那塊</p>'), { do: 'mark', on: 'a', words: '單執行緒', with: 'marker', color: 'green' }, { do: 'mark', on: 'a', words: '為什麼快', with: 'ring', color: 'blue' }, choices()]);
    await page.waitForSelector('[data-id="a"] .wb-ann path');
    await page.waitForSelector('.wb-choice');
    s.turn([write('a', '<p>單執行緒為什麼快：不用等鎖</p>'), choices()]);
    const check = async (label) => {
      await page.waitForFunction(() => document.querySelector('[data-id="a"]')?.textContent.includes('不用等鎖'));
      await written(page, '[data-id="a"]');
      assert.deepEqual([await page.locator('.wb-hl').count(), await page.locator('.wb-ann').count(), await page.locator('.wb-circ-target').count()], [0, 0, 0], label);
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

test('T4b 複習包有查證紀錄：側欄多一項查證來源，按了在下面列出網址', async () => {
  const s = await liveSession({ width: 1440 });
  try {
    s.turn([intro(), choices()]);
    s.h.run(['end', s.dir]);
    const { newHome } = await import('../server/library/home-record.ts');
    fs.writeFileSync(path.join(s.dir, 'home.json'), JSON.stringify(newHome({ phase: 'done', verified: 'verified', webSources: ['https://redis.io/docs/'] })));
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
