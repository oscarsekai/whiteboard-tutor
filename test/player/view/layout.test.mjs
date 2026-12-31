// 白板區的排版計算（player/view/layout.ts）：不開瀏覽器，給寬度與高度就看結果。
import test from 'node:test';
import assert from 'node:assert/strict';
import { PHONE_MAX, arrangement, boardX, menuLift, scaleToFollow, rowMargins, sheetSpots } from '../../../player/view/layout.ts';

// 側欄打開時佔掉的寬度（player.css 的 .wb-side）
const SIDE = 240;
/** 視窗這麼寬、側欄開或關時怎麼排；手機寬度時側欄蓋在白板上，不佔寬度。 */
const inWindow = (width, side) => {
  const phone = width <= PHONE_MAX;
  const { oneColumn, notesOnTop } = arrangement(side && !phone ? width - SIDE : width, phone);
  return oneColumn ? '一欄' : notesOnTop ? '兩欄' : '三欄';
};

test('排法：三欄縮到 70% 為止、兩欄縮到 60% 為止，手機寬度一律一欄；側欄開著時照剩下的寬度算', () => {
  for (const [width, side, want] of [
    // 側欄關著
    [1500, false, '三欄'], [1008, false, '三欄'], [1007, false, '兩欄'], [641, false, '兩欄'], [640, false, '一欄'], [390, false, '一欄'],
    // 側欄開著
    [1500, true, '三欄'], [1248, true, '三欄'], [1247, true, '兩欄'], [860, true, '兩欄'], [859, true, '一欄'], [641, true, '一欄'], [640, true, '一欄'],
  ]) assert.equal(inWindow(width, side), want, `視窗 ${width}px，側欄${side ? '開' : '關'}`);
});

test('題目的寬度：並排時跨板書和圖，排成一欄時跟著白板區、最窄 480', () => {
  assert.equal(arrangement(1500, false).questionWidth, 1008);
  assert.equal(arrangement(620, false).questionWidth, 1008);
  assert.equal(arrangement(619, false).questionWidth, 595);
  assert.equal(arrangement(640, true).questionWidth, 616);
  assert.equal(arrangement(390, true).questionWidth, 480);
});

test('縮放與水平位置：有、沒有今日重點，焦點在板書或今日重點', () => {
  for (const [width, phone, hasNotes, column, scale, x] of [
    [2000, false, true, 'main', 1, 456],
    [1500, false, false, 'main', 1, 206],
    [1500, false, true, 'main', 1, 2],
    [1260, false, false, 'main', 1, 86],
    [1260, false, true, 'main', 0.875, -24.5],
    [1008, false, true, 'notes', 0.7, -19.6],
    [1007, false, true, 'notes', 0.975, -26.9],
    [620, false, false, 'main', 0.6, -16.4],
    [619, false, false, 'main', 1, -28],
    [401, false, false, 'main', 401 / 480, -40 * (401 / 480)], // 一欄剛好填滿，兩邊不留空
    [640, true, true, 'main', 1, -28],
    [390, true, false, 'main', 366 / 480, 12 - 40 * (366 / 480)],
  ]) {
    const label = `${width}px${phone ? ' 手機' : ''}，${hasNotes ? '有' : '沒有'}今日重點，焦點 ${column}`;
    const s = scaleToFollow(width, phone, hasNotes);
    assert.ok(Math.abs(s - scale) < 1e-9, `${label}：縮放 ${s}`);
    const got = boardX({ width, phone, scale: s, left: 0, column, hasNotes });
    assert.ok(Math.abs(got - x) < 1e-6, `${label}：水平位置 ${got}`);
  }
});

test('水平位置：第二塊白板、學習者自己放大過也對得到', () => {
  assert.equal(boardX({ width: 1500, phone: false, scale: 1, left: 1496, column: 'main', hasNotes: false }), 206 - 1496);
  // 放大到三欄放不下：焦點在今日重點時把那一欄置中，不然板書和圖置中
  const zoomed = { width: 1500, phone: false, scale: 2, left: 0, hasNotes: true };
  assert.equal(boardX({ ...zoomed, column: 'notes' }), 750 - (1096 + 180) * 2);
  assert.equal(boardX({ ...zoomed, column: 'main' }), 750 - 544 * 2);
  // 手機寬度：一欄比畫面寬時從開頭看起
  assert.equal(boardX({ width: 390, phone: true, scale: 1, left: 0, column: 'main', hasNotes: false }), 12 - 40);
});

const item = (row, height, question = false) => ({ row, height, question });
/** 上邊距換回每個元素的上緣，比較好讀。 */
const tops = (items, margins) => {
  let bottom = 0;
  return items.map(({ height }, i) => {
    const top = bottom + margins[i];
    bottom = top + height;
    return top;
  });
};
const place = (main, visual, rows, oneColumn) => {
  const m = rowMargins({ main, visual }, rows, oneColumn);
  return { main: tops(main, m.main), visual: tops(visual, m.visual) };
};

test('列對齊，三欄：同一列從同一條線開始，下一列從較低的那欄底下 32px 開始', () => {
  // 第一列一段板書配兩張圖，圖比較高
  assert.deepEqual(place([item(0, 100), item(1, 50)], [item(0, 200), item(0, 80), item(1, 60)], 2, false),
    { main: [0, 344], visual: [0, 232, 344] });
});

test('列對齊，一欄：圖接在這一列的板書下面，下一列接在圖下面', () => {
  assert.deepEqual(place([item(0, 100), item(1, 50)], [item(0, 200), item(0, 80), item(1, 60)], 2, true),
    { main: [0, 476], visual: [132, 364, 558] });
});

test('列對齊：題目排在這一列全部內容下面，後面還有下一列時接在題目下面', () => {
  const main = [item(0, 100), item(0, 40, true), item(1, 50)];
  const visual = [item(0, 200), item(1, 60)];
  assert.deepEqual(place(main, visual, 2, false), { main: [0, 232, 304], visual: [0, 304] });
  assert.deepEqual(place(main, visual, 2, true), { main: [0, 364, 436], visual: [132, 518] });
});

test('列對齊：只有題目或只有圖的列也排得好', () => {
  assert.deepEqual(place([item(0, 40, true)], [item(1, 60)], 2, false), { main: [0], visual: [72] });
  assert.deepEqual(rowMargins({ main: [], visual: [] }, 0, false), { main: [], visual: [] });
});

test('白板位置：兩塊一排，下一排從上一排最高那塊底下再隔 120px 開始', () => {
  assert.deepEqual(sheetSpots([{ width: 1496, height: 300 }, { width: 1088, height: 700 }, { width: 1496, height: 200 }]),
    [{ left: 0, top: 0 }, { left: 1496, top: 0 }, { left: 0, top: 820 }]);
  assert.deepEqual(sheetSpots([]), []);
});

test('舉手選單：旁邊放得下不移，放不下移到底部面板上方 8px；上面不夠高時不超出畫面', () => {
  const dock = { left: 200, right: 960, top: 640, bottom: 884 };
  assert.equal(menuLift({ left: 960, top: 660, bottom: 796 }, dock), 0);
  assert.equal(menuLift({ left: 950, top: 660, bottom: 796 }, dock), 164);
  assert.equal(menuLift({ left: 950, top: 480, bottom: 616 }, dock), 0);
  assert.equal(menuLift({ left: 950, top: 160, bottom: 296 }, { ...dock, top: 100 }), 152);
});
