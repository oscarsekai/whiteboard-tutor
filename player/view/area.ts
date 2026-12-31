// 量可視範圍：白板區有多大、控制列與底部面板蓋住哪裡。只量，什麼都不改。

export interface AreaParts { stage: HTMLElement; viewport: HTMLElement; topLeft: HTMLElement; topRight: HTMLElement; dock: HTMLElement }

export function openArea({ stage, viewport, topLeft, topRight, dock }: AreaParts) {
  return {
    /** 白板區的左緣；側欄打開時在側欄右邊。 */
    left: (): number => stage.getBoundingClientRect().left,
    width: (): number => viewport.clientWidth,
    height: (): number => viewport.clientHeight,
    /** 頂部控制列下緣再留 8px：鏡頭對齊白板頂端時，標題列不被縮放膠囊和右上角按鈕蓋住。 */
    safeTop: (): number => Math.max(topLeft.getBoundingClientRect().bottom, topRight.getBoundingClientRect().bottom) + 8,
    /** 底部面板上緣再留 16px；面板展開選項時會變高，所以每次都量目前的實際位置。 */
    safeBottom: (): number => dock.getBoundingClientRect().top - 16,
    /** 蓋在白板上的幾塊，換成從白板區左緣算的位置。 */
    covers() {
      const offset = stage.getBoundingClientRect().left;
      return [dock, topLeft, topRight].map((el) => el.getBoundingClientRect())
        .map((r) => ({ left: r.left - offset, right: r.right - offset, top: r.top, bottom: r.bottom }));
    },
  };
}
export type Area = ReturnType<typeof openArea>;
