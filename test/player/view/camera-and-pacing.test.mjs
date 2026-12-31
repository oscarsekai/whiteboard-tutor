import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { choices, say } from '../../helpers.mjs';
import { liveSession, closeBrowser, recordTimeline, safeTop } from '../../browser.mjs';

after(closeBrowser);

const w = (id, html, board = 'redis_arch', title) => ({ do: 'note', id, board, place: 'body', html, ...(title ? { title } : {}) });
/** 某塊白板某一欄在畫面上的中心 x。 */
const colCenter = (page, id, col = 'main') =>
  page.locator(`.wb-space[data-board="${id}"] .wb-${col}`)
  .evaluate((el) => { const r = el.getBoundingClientRect(); return (r.left + r.right) / 2; });
// 白板區放得下 main＋visual 時，兩欄整組置中：1400 寬、側欄占 240 時板書欄中心在 556
const MAIN_CENTER_WIDE = 556;
const spaceRect = (page, id) => page.locator(`.wb-space[data-board="${id}"]`).evaluate((el) => {
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, width: r.width };
});

test('T27 新白板在右邊、鏡頭 100% 把焦點所在的欄置中並對齊頂端；目錄列出白板並可跳回', async () => {
  const width = 1400;
  const s = await liveSession({ width });
  try {
    s.turn([w('a', '<p>架構</p>', 'redis_arch', 'Redis 架構'), choices()]);
    s.turn([w('b', '<p>細節</p>'), choices()]);
    await s.page.waitForSelector('.wb-item[data-id="b"]');
    s.turn([w('c', '<p>美食街</p>', 'food_court', '美食街比喻'), choices()]);
    await s.page.waitForSelector('.wb-item[data-id="c"]');
    await s.page.waitForTimeout(1200);
    const a = await spaceRect(s.page, 'redis_arch');
    const b = await spaceRect(s.page, 'food_court');
    // 兩塊一排、並排時邊緣相接，內容之間隔兩邊的 40px 邊距
    assert.ok(b.left >= a.left + a.width - 1 && Math.abs(b.top - a.top) <= 1, '新白板在舊白板右邊');
    // 沒寫今日重點的白板寬 1088px、縮放固定 100%；1400 寬放得下 main＋visual，兩欄整組置中
    assert.ok(Math.abs(b.width - 1088) <= 1, `寬 ${b.width}`);
    assert.equal(await s.page.locator('.wb-zoom-pct').innerText(), '100%');
    const c = await colCenter(s.page, 'food_court');
    assert.ok(Math.abs(c - MAIN_CENTER_WIDE) <= 20, `板書欄跟圖欄整組置中：${c}`);
    const top = await safeTop(s.page);
    assert.ok(Math.abs(b.top - top) <= 20, `頂端對齊控制列下方：${b.top}`);
    assert.deepEqual(await s.page.locator('.wb-toc-list button').allInnerTexts(), ['Redis 架構', '美食街比喻']);
    await s.page.locator('.wb-toc-list button', { hasText: 'Redis 架構' }).click();
    await s.page.waitForTimeout(1200);
    const back = await spaceRect(s.page, 'redis_arch');
    const bc = await colCenter(s.page, 'redis_arch');
    assert.ok(Math.abs(bc - MAIN_CENTER_WIDE) <= 20 && Math.abs(back.top - top) <= 20, JSON.stringify({ back, bc }));
  } finally {
    await s.close();
  }
});

test('T28 拖曳平移不跳氣泡；縮放改百分比；回合中拖曳後不再跟隨，下一回合恢復', async () => {
  const s = await liveSession({ query: '?cps=6' });
  try {
    s.turn([w('a', '<p>第一段</p>', 'redis_arch', 'Redis 架構'), choices()]);
    await s.page.waitForSelector('.wb-item[data-id="a"]');
    await s.page.waitForTimeout(1100);
    const before = await spaceRect(s.page, 'redis_arch');
    const box = await s.page.locator('.wb-item[data-id="a"]').boundingBox();
    await s.page.mouse.move(box.x + 10, box.y + 10);
    await s.page.mouse.down();
    await s.page.mouse.move(box.x + 60, box.y + 90, { steps: 5 });
    await s.page.mouse.up();
    const moved = await spaceRect(s.page, 'redis_arch');
    assert.ok(Math.abs(moved.left - before.left - 50) <= 2 && Math.abs(moved.top - before.top - 80) <= 2,
      JSON.stringify({ before, moved }));
    assert.equal(await s.page.locator('.wb-bubble.is-open').count(), 0);
    const pct = () => s.page.locator('.wb-zoom-pct').innerText();
    const p0 = await pct();
    await s.page.getByRole('button', { name: '放大' }).click();
    const p1 = await pct();
    assert.notEqual(p1, p0);
    assert.match(p1, /^\d+%$/);
    await s.page.getByRole('button', { name: '縮小' }).click();
    await s.page.mouse.move(700, 400);
    // 兩指滑動（沒按 ctrl 的滾輪）是捲動，捏合（ctrl＋滾輪）才縮放
    const p2 = await pct();
    await s.page.mouse.wheel(0, 300);
    assert.equal(await pct(), p2, '沒按 ctrl 的滾輪不縮放');
    await s.page.keyboard.down('Control');
    await s.page.mouse.wheel(0, 300);
    await s.page.keyboard.up('Control');
    assert.notEqual(await pct(), p2);

    // 回合播到一半時拖曳：這回合剩下的不再移鏡頭（講稿和書寫並行，所以 b 放在第二段講稿後面，要等第一段停留完）
    s.turn([say('先講一段比較長的話讓回合停在這裡'), say('短'), w('b', '<p>新白板</p>', 'other', '另一塊'), choices()]);
    await s.page.waitForFunction(() => document.querySelector('.wb-transcript').textContent.startsWith('先講'));
    await s.page.mouse.move(300, 300);
    await s.page.mouse.down();
    await s.page.mouse.move(340, 320, { steps: 4 });
    await s.page.mouse.up();
    const dragged = await spaceRect(s.page, 'redis_arch');
    await s.page.keyboard.press('ArrowRight');
    await s.page.waitForSelector('.wb-item[data-id="b"]');
    await s.page.waitForTimeout(1200);
    const still = await spaceRect(s.page, 'redis_arch');
    assert.ok(Math.abs(still.left - dragged.left) <= 1 && Math.abs(still.top - dragged.top) <= 1, '鏡頭沒動');
    s.turn([w('c', '<p>下一回合</p>', 'other'), choices()]);
    await s.page.waitForSelector('.wb-item[data-id="c"]');
    await s.page.waitForTimeout(1200);
    const other = await spaceRect(s.page, 'other');
    const oc = await colCenter(s.page, 'other');
    assert.ok(Math.abs(oc - MAIN_CENTER_WIDE) <= 20 && Math.abs(other.top - await safeTop(s.page)) <= 20,
      `恢復跟隨：${JSON.stringify({ other, oc })}`);
  } finally {
    await s.close();
  }
});

const within = (actual, expected, label) =>
  assert.ok(Math.abs(actual - expected) <= expected * 0.2, `${label}：${actual}ms，預期約 ${expected}ms`);

test('T29 講稿停留時間依字數、最少 1.2 秒、除以速度；rest 也除以速度', async () => {
  // 講稿和書寫並行：停留時間量「這段講稿出現 → 下一段講稿出現」；rest 在書寫線上，量它前後兩條板書
  const s = await liveSession({ query: '?cps=30' });
  try {
    const at = await recordTimeline(s.page);
    const t30 = '一'.repeat(30);
    const t60 = '二'.repeat(60);
    s.turn([say(t30), w('x1', '<p>1</p>', 'redis_arch', 'R'), say(t60), w('x2', '<p>2</p>'), say('結'), choices()]);
    within(await at('say', t60) - await at('say', t30), 1200, '30 字');
    within(await at('say', '結') - await at('say', t60), 2000, '60 字');
    await s.page.waitForSelector('.wb-choice');
    await s.page.getByRole('button', { name: '2x' }).click();
    const t60b = '三'.repeat(60);
    s.turn([say(t60b), w('x3', '<p>3</p>'), { do: 'rest', seconds: 1 }, w('x4', '<p>4</p>'), say('完'), choices()]);
    within(await at('say', '完') - await at('say', t60b), 1000, '2x 60 字');
    within(await at('item', 'x4') - await at('item', 'x3'), 500, '2x rest 1 秒');
  } finally {
    await s.close();
  }
});

test('T30 暫停／繼續、空白鍵與右方向鍵跳下一條、輸入框裡空白鍵照常、手動步進', async () => {
  // 講稿和書寫並行：板書放在講稿後面時會跟講稿一起開始，所以用「下一段講稿要等前一段停留完」來擋住
  const s = await liveSession({ query: '?cps=2' });
  try {
    s.turn([say('很長很長的一段講稿'), say('第二段講稿也很長很長'), w('a', '<p>a</p>', 'redis_arch', 'R'), { do: 'rest', seconds: 10 }, w('b', '<p>b</p>'),
      say('第三段講稿'), w('c', '<p>c</p>'), choices()]);
    await s.page.waitForFunction(() => document.querySelector('.wb-transcript').textContent === '很長很長的一段講稿');
    await s.page.getByRole('button', { name: '暫停' }).click();
    await s.page.keyboard.press('Space');
    await s.page.waitForTimeout(600);
    assert.equal(await s.page.locator('[data-id="a"]').count(), 0, '暫停中不往下播');
    await s.page.getByRole('button', { name: '繼續' }).click();
    await s.page.waitForSelector('[data-id="a"]', { timeout: 2000 });
    await s.page.waitForTimeout(400);
    // 書寫線停在 rest：右方向鍵直接跳過
    await s.page.keyboard.press('ArrowRight');
    await s.page.waitForSelector('[data-id="b"]', { timeout: 1000 });
    await s.page.locator('.wb-input input').focus();
    await s.page.keyboard.press('Space');
    assert.equal(await s.page.locator('.wb-input input').inputValue(), ' ');
    await s.page.waitForTimeout(300);
    assert.equal(await s.page.locator('[data-id="c"]').count(), 0, '輸入框裡的空白鍵不跳');
    await s.page.locator('.wb-input input').fill('');
    await s.page.locator('.wb-input input').blur();
    await s.page.getByRole('button', { name: '手動' }).click();
    await s.page.waitForTimeout(1500);
    assert.equal(await s.page.locator('[data-id="c"]').count(), 0, '手動時不自動往下');
    // 書寫線閒著、等第二段講稿：空白鍵結束這段講稿，第三段講稿和 c 一起開始
    await s.page.keyboard.press('Space');
    await s.page.waitForSelector('[data-id="c"]', { timeout: 1000 });
    // 畫東西的指令畫完也停下：c 之後的選項要再按鍵才出現（先放過 c 的停頓，再結束第三段講稿）
    await s.page.waitForTimeout(1200);
    assert.equal(await s.page.locator('.wb-choice').count(), 0, '板書畫完停下等按鍵');
    await s.page.keyboard.press('Space');
    await s.page.waitForTimeout(300);
    assert.equal(await s.page.locator('.wb-choice').count(), 0, '第三段講稿還在等按鍵');
    await s.page.keyboard.press('Space');
    await s.page.waitForSelector('.wb-choice', { timeout: 1000 });
  } finally {
    await s.close();
  }
});

test('T31 結構圖後面的講稿等圖層動畫播完才出現', async () => {
  // 時間從圖放上去算；擋掉手繪化，不把第一次載入 svg2roughjs 的時間算進來
  const s = await liveSession({ query: '?cps=1000', noRough: true });
  try {
    const at = await recordTimeline(s.page);
    const layers = [1, 2, 3, 4].map((i) => `<g data-layer="l${i}"><rect x="${i * 100}" y="20" width="80" height="80"/></g>`);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 680 380">${layers.join('')}</svg>`;
    s.turn([w('a', '<p>a</p>', 'redis_arch', 'R'), { do: 'show', id: 'd', as: 'sketch', svg, board: 'redis_arch' }, say('看這張圖'),
      choices()]);
    const d = await at('item', 'd');
    // 4 個沒有框線的色塊，各 180ms
    within(await at('say', '看這張圖') - d, 720, '講稿等圖層播完');
  } finally {
    await s.close();
  }
});
