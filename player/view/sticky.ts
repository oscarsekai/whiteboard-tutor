// 長回合的圖跟著停：往下讀板書時，旁邊的圖留在看得到的地方。
import type { Area } from './area.ts';
import type { Camera } from './camera.ts';
import { FIT_W, ITEM_GAP } from './layout.ts';
import { isQuestion, rowItems, type Sheet, type Sheets } from './sheets.ts';

const SHEET_PAD_BOTTOM = 40;

/** 這塊白板每一列的板書底部與題目上緣。 */
function rowEdges(sp: Sheet) {
  const end = new Map<string | undefined, number>();
  const question = new Map<string | undefined, number>();
  for (const el of rowItems(sp.cols.main)) {
    const { row } = el.dataset;
    if (isQuestion(el)) question.set(row, el.offsetTop);
    else end.set(row, Math.max(end.get(row) ?? 0, el.offsetTop + el.offsetHeight));
  }
  return { end, question };
}

/**
 * 板書和圖並排時，一列的板書往上捲過頭，這列的圖（同列有幾張就整組）往下移、停在可視區上緣，
 * 最多移到圖的底部對齊這列板書的底部，不蓋到下一列；最後一列最多到這塊白板內容的底部，不越過下一排的白板。
 * 這一列有題目時停在題目上面。用 CSS translate，不改版面。
 * 板書和圖不並排（窄視窗）時不移。screenBox 與 offsetTop 都不含這個位移，鏡頭照原本的位置算。
 */
export function stickVisuals({ sheets, camera, area }: { sheets: Sheets; camera: Camera; area: Area }): void {
  const scale = camera.now.s;
  const wide = !sheets.shape().oneColumn && FIT_W * scale <= area.width();
  const top = area.safeTop();
  for (const sp of sheets.all()) {
    const { end, question } = rowEdges(sp);
    const rows = new Map<string | undefined, HTMLElement[]>();
    for (const el of rowItems(sp.cols.visual)) rows.set(el.dataset.row, [...rows.get(el.dataset.row) ?? [], el]);
    for (const [row, els] of rows) {
      let shift = 0;
      const textEnd = end.get(row);
      if (wide && textEnd !== undefined) {
        const [first, last] = [els[0], els[els.length - 1]];
        const asked = question.get(row);
        // 最後一列的底線是這塊白板內容的底部（白板兩塊一排、下面可能還有一排，不能越過自己這塊）
        const floor = asked !== undefined ? asked - ITEM_GAP
          : Number(row) === sp.rows - 1 ? sp.el.offsetHeight - SHEET_PAD_BOTTOM : textEnd;
        const room = floor - (last.offsetTop + last.offsetHeight);
        // 圖的底部也不移到底部面板後面：可視區比圖矮時，寧可頂端被控制列蓋一點
        const toBottom = (area.safeBottom() - camera.screenBox(last).bottom) / scale;
        shift = Math.max(0, Math.min((top - camera.screenBox(first).top) / scale, room, toBottom));
      }
      for (const el of els) el.style.translate = shift ? `0 ${Math.round(shift)}px` : '';
    }
  }
}
