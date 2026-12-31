// 白板區的排版計算：給寬度與高度就回結果，不碰畫面，也不記狀態。

/** 欄：板書、圖、今日重點。 */
export type Column = 'main' | 'visual' | 'notes';
// 一塊白板由左到右三欄：main（板書）→ visual（圖）→ notes（今日重點）；欄距 48、左右邊距 40
export const COLUMNS: Record<Column, [left: number, width: number]> = { main: [40, 480], visual: [568, 480], notes: [1096, 360] };
// 同一欄裡元素的間距
export const ITEM_GAP = 32;
const SHEET_W = 1496;
// main＋visual 加左右邊距的寬度
const WIDE_W = COLUMNS.visual[0] + COLUMNS.visual[1] + COLUMNS.main[0];
// 題目從板書欄左緣跨到圖欄右緣
const QUESTION_W = COLUMNS.visual[0] + COLUMNS.visual[1] - COLUMNS.main[0];
// 白板在畫布上兩塊一排、往下換排。
// 白板本身左右各有 40px 邊距，所以並排的兩塊不再加間距，內容之間就隔 80px；
// 白板底部有 40px 邊距，排與排之間再加 120px，內容之間隔 160px。
const SHEETS_PER_ROW = 2;
const SHEET_GAP = 0;
const ROW_GAP = 120;
// 視窗到這麼寬都算手機寬度；樣式檔讀不到這個值，side/drawer.css 的 640px 要一起改。鏡頭把一欄縮到放得進畫面，左右各留 12px
export const PHONE_MAX = 640;
const PHONE_MARGIN = 12;
// 板書加圖連同左右各留的一點空白放得進白板區，就把兩欄一起框住；白板自己的邊距可以落在畫面外，側欄打開時兩欄才不會被切到
export const FIT_W = QUESTION_W + 2 * PHONE_MARGIN;
// 三欄（板書、圖、今日重點）連同左右各留的一點空白
const FIT_ALL_W = COLUMNS.notes[0] + COLUMNS.notes[1] - COLUMNS.main[0] + 2 * PHONE_MARGIN;
// 有今日重點時三欄一起縮進畫面；要縮到比這還小，今日重點就移到標題下面
const ALL_MIN_SCALE = 0.7;
// 兩欄放不下時整組縮小；要縮到比這還小字就看不清楚，改成由上往下排成一欄
const PAIR_MIN_SCALE = 0.6;

/** 這麼寬的內容放進白板區要縮到多少；無條件捨去，縮完才不會差一點點放不下。 */
const scaleFor = (content: number, width: number): number => Math.min(1, Math.floor((width / content) * 1000) / 1000);

export interface Arrangement { oneColumn: boolean; notesOnTop: boolean; questionWidth: number }
/**
 * 白板區這麼寬時怎麼排：oneColumn 由上往下排成一欄，notesOnTop 今日重點排到標題下面（三欄一起縮進來字會太小），
 * questionWidth 題目的寬度。phone 是手機寬度，看的是整個視窗，不是扣掉側欄的白板區。
 */
export function arrangement(width: number, phone: boolean): Arrangement {
  const oneColumn = phone || scaleFor(FIT_W, width) < PAIR_MIN_SCALE;
  return {
    oneColumn,
    notesOnTop: oneColumn || scaleFor(FIT_ALL_W, width) < ALL_MIN_SCALE,
    questionWidth: oneColumn ? Math.min(QUESTION_W, Math.max(COLUMNS.main[1], width - 2 * PHONE_MARGIN)) : QUESTION_W,
  };
}

/**
 * 自動跟隨時的縮放：放得下就 100%，放不下就整組縮小（有今日重點而且三欄並排時算三欄，不然算板書加圖）；
 * 排成一欄時讓那一欄放得進畫面。
 */
export function scaleToFollow(width: number, phone: boolean, hasNotes: boolean): number {
  const { oneColumn, notesOnTop } = arrangement(width, phone);
  // 不是手機時，一欄放得下就維持 100%，不為了留邊再縮
  if (oneColumn) return Math.min(1, (width - (phone ? 2 * PHONE_MARGIN : 0)) / COLUMNS.main[1]);
  return scaleFor(hasNotes && !notesOnTop ? FIT_ALL_W : FIT_W, width);
}

/** 鏡頭看著哪一欄；題目跨兩欄，自己算一種。 */
export type FocusColumn = Column | 'question';
interface BoardPlace { width: number; phone: boolean; scale: number; left: number; column: FocusColumn; hasNotes: boolean }
/**
 * 鏡頭的水平位置；left 是這塊白板在畫布上的左緣，column 是焦點那一欄。
 * 白板區放得下 main＋visual（含左右邊距）時，板書和圖整組放在白板區正中間；
 * 焦點在 notes 而整塊白板放不下時，跟太窄時一樣把焦點那欄置中。
 */
export function boardX({ width, phone, scale, left, column, hasNotes }: BoardPlace): number {
  const { oneColumn, notesOnTop, questionWidth } = arrangement(width, phone);
  const center = (x: number, w: number): number => width / 2 - (left + x + w / 2) * scale;
  const [x0] = COLUMNS.main;
  if (oneColumn) {
    // 比白板區寬時從開頭看起，置中會切掉每一行的頭
    return questionWidth * scale <= width ? center(x0, questionWidth) : PHONE_MARGIN - (left + x0) * scale;
  }
  const pair = center(0, WIDE_W);
  if (notesOnTop || !hasNotes) return pair;
  // 三欄放得下、但板書加圖置中後今日重點會落在畫面外：改成整塊白板置中
  const [nx, nw] = COLUMNS.notes;
  if (pair + (left + nx + nw) * scale <= width) return pair;
  return FIT_ALL_W * scale <= width ? center(0, SHEET_W) : column === 'notes' ? center(nx, nw) : pair;
}

export interface RowItem { row: number; height: number; question: boolean }
/**
 * 列對齊：每一列的 main 與 visual 都從同一條水平線開始，這條線是兩欄目前底部較低的那條再加間距；
 * 同一列裡後面的元素接在自己那欄下面。題目跨板書與圖兩欄，排在這一列所有內容下面，下一列再排在題目下面。
 * main、visual 是各欄由上到下的內容，rows 是總共幾列；回傳兩欄每個元素的上邊距。
 */
export function rowMargins({ main, visual }: { main: RowItem[]; visual: RowItem[] }, rows: number, oneColumn: boolean) {
  /** bottom 是這一欄目前最後一個元素的底部（欄內座標）；還沒有元素是 null。 */
  interface Placed { list: RowItem[]; margins: number[]; bottom: number | null }
  const column = (list: RowItem[]): Placed => ({ list, margins: [], bottom: null });
  const [a, b] = [column(main), column(visual)];
  let questionBottom: number | null = null;
  const below = (): number => Math.max(...[a.bottom, b.bottom, questionBottom].map((y) => (y === null ? 0 : y + ITEM_GAP)));
  const next = ({ list, margins }: Placed): RowItem | undefined => list[margins.length];
  /** 放一個，回傳它的底部。 */
  const put = (col: Placed, item: RowItem, top: number): number => {
    col.margins.push(top - (col.bottom ?? 0));
    return (col.bottom = top + item.height);
  };
  for (let row = 0; row < rows; row++) {
    const line = below();
    for (const col of [a, b]) {
      let top = oneColumn ? below() : line; // 排成一欄時，圖接在這一列的板書下面
      for (let item = next(col); item?.row === row && !item.question; item = next(col)) top = put(col, item, top) + ITEM_GAP;
    }
    // 題目放在板書欄裡（寬度跨過圖欄），同一列裡排在最後
    for (let item = next(a); item?.row === row; item = next(a)) questionBottom = put(a, item, Math.max(line, below()));
  }
  return { main: a.margins, visual: b.margins };
}

/**
 * 白板在畫布上的位置：照開的順序兩塊一排，同一排由左到右接著排，下一排從上一排最高那塊的底下再隔一段開始。
 * sizes 是每塊的大小，回傳每塊的位置。
 */
export function sheetSpots(sizes: { width: number; height: number }[]): { left: number; top: number }[] {
  const spots: { left: number; top: number }[] = [];
  let top = 0;
  for (let i = 0; i < sizes.length; i += SHEETS_PER_ROW) {
    const row = sizes.slice(i, i + SHEETS_PER_ROW);
    let left = 0;
    for (const { width } of row) {
      spots.push({ left, top });
      left += width + SHEET_GAP;
    }
    top += Math.max(...row.map(({ height }) => height)) + ROW_GAP;
  }
  return spots;
}

type Edges = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>;
/**
 * 角落的選單要往上移多少才不蓋住底部面板：旁邊放得下就不移，放不下就移到面板上方 8px。
 * menu、dock 是還沒移動時的方框。上面不夠高時最多移到離畫面頂端 8px，選單要整個看得到，這時還是會蓋到面板。
 */
export function menuLift(menu: Edges, dock: Edges): number {
  if (menu.left >= dock.right || menu.bottom <= dock.top) return 0;
  return Math.max(0, Math.min(menu.bottom - dock.top + 8, menu.top - 8));
}
