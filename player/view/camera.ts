// 鏡頭：位置與縮放、對齊一塊白板、換寬度時留在原地、不讓內容整個離開畫面。
// 鏡頭在哪裡只有這裡能改；什麼時候該移由 follow.ts 與 index.ts 決定。
import type { Area } from './area.ts';
import { boardX, COLUMNS, scaleToFollow, type FocusColumn } from './layout.ts';
import type { Sheet, Sheets } from './sheets.ts';

export const TITLE_H = 48;
// 學習者上下捲時難免左右偏一點：偏不到這麼多，開關側欄時仍算沒有左右移開過
const DRIFT = 40;
// 捲動或縮放時，內容每一邊至少有這麼多留在畫面裡
const KEEP = 60;
// 上面少留一點：往下讀時板書本來就會一行一行捲上去
const KEEP_TOP = 20;

export interface Box { top: number; bottom: number; left: number; right: number }
/** 把記住的那一塊放回控制列下緣同樣的地方。 */
type Restore = () => void;

export interface CameraOptions {
  world: HTMLElement; area: Area; sheets: Sheets;
  /** 這塊白板的焦點在哪一欄；焦點不在這裡就是板書。 */
  focusColumn(board: string): FocusColumn;
  /** 鏡頭套用到畫面上了；animate 是用動畫移過去。 */
  onApplied(animate: boolean): void;
}

export function createCamera({ world, area, sheets, focusColumn, onApplied }: CameraOptions) {
  const cam = { x: 0, y: 0, s: 1 };
  let board: string | null = null; // 鏡頭在哪塊白板
  let auto = { x: 0, s: 1 }; // 上次自動對位的水平位置與縮放
  let ownScale: number | null = null; // 學習者在手機寬度時自己縮放過，之後照他的
  let pulledBack = false; // 學習者捲到底，只剩邊邊看得到
  const here = (): Sheet | undefined => sheets.get(board);

  const place = (): void => { world.style.transform = `translate(${cam.x}px, ${cam.y}px) scale(${cam.s})`; };
  /** 套用到畫面。 */
  function apply(animate: boolean): void {
    world.classList.toggle('is-moving', animate);
    place();
    onApplied(animate);
  }
  /** 立刻平移，不走 1 秒的移動動畫；動畫正在進行時，從平移後的位置接著走完。 */
  function shift(dx: number, dy: number): void {
    const moving = world.classList.contains('is-moving');
    const now = new DOMMatrix(getComputedStyle(world).transform);
    cam.x += dx;
    cam.y += dy;
    if (moving) {
      world.classList.remove('is-moving');
      world.style.transform = `translate(${now.e + dx}px, ${now.f + dy}px) scale(${now.a})`;
      world.getBoundingClientRect(); // 先套用，下一行才會從這裡開始動
      world.classList.add('is-moving');
    }
    place();
  }

  /** 鏡頭所在白板的標題在畫面上的上緣；還沒有白板時 null。 */
  const titleTop = (): number | null => {
    const sp = here();
    return sp ? sp.top * cam.s + cam.y : null;
  };
  const targetX = (name: string, column: FocusColumn): number => boardX({
    width: area.width(), phone: sheets.isPhone(), scale: cam.s, left: sheets.get(name)?.left ?? 0, column, hasNotes: sheets.hasNotes(name),
  });
  /** 自動跟隨時的縮放；手機寬度時學習者縮放過就照他的。 */
  const followScale = (name = board): number =>
    (sheets.isPhone() && ownScale !== null ? ownScale : scaleToFollow(area.width(), sheets.isPhone(), sheets.hasNotes(name)));

  /** 元素（或它上面的標記）照鏡頭目前的目標位置算出來的畫面方框；鏡頭還在移動時也算得對。 */
  function screenBox(el: HTMLElement, marks: Element[] | null = null): Box {
    let [top, bottom, left, right] = [0, el.offsetHeight, 0, el.offsetWidth];
    const rects = marks?.flatMap((m) => [...m.getClientRects()]) ?? [];
    if (rects.length) {
      const base = el.getBoundingClientRect();
      const k = el.offsetWidth / (base.width || 1);
      top = Math.min(...rects.map((r) => (r.top - base.top) * k));
      bottom = Math.max(...rects.map((r) => (r.bottom - base.top) * k));
      left = Math.min(...rects.map((r) => (r.left - base.left) * k));
      right = Math.max(...rects.map((r) => (r.right - base.left) * k));
    }
    const sp = sheets.of(el);
    const ox = (sp?.left ?? 0) + el.offsetLeft;
    const oy = (sp?.top ?? 0) + el.offsetTop;
    return {
      top: (oy + top) * cam.s + cam.y, bottom: (oy + bottom) * cam.s + cam.y,
      left: (ox + left) * cam.s + cam.x, right: (ox + right) * cam.s + cam.x,
    };
  }
  /** 記住畫面上高度 top 那裡是什麼：白板標題，或最上面那個還看得到的板書、圖。縮放或重排之後呼叫回傳的函式放回去。 */
  function anchorAt(top: number): Restore {
    const title = (): number => titleTop() ?? 0;
    const items = title() + TITLE_H * cam.s > top ? [] : [...here()?.el.querySelectorAll<HTMLElement>('.wb-item') ?? []];
    const [inSight] = items.map((el) => ({ el, box: screenBox(el) })).filter(({ box }) => box.bottom > top)
      .sort((a, b) => a.box.top - b.box.top);
    const where = (): number => (inSight ? screenBox(inSight.el).top : title());
    const gap = (where() - top) / cam.s;
    return () => { cam.y += area.safeTop() + gap * cam.s - where(); };
  }
  /** 現在的位置與縮放就是自動對位的。 */
  const settle = (): void => { auto = { x: cam.x, s: cam.s }; };
  /** 照現在的寬度縮放、左右對位。 */
  function realign(restore: Restore = anchorAt(area.safeTop())): void {
    if (board === null) return;
    cam.s = followScale();
    cam.x = targetX(board, focusColumn(board));
    restore();
    settle();
  }
  /**
   * 白板區從 old 換成 now 這麼寬：重新縮放、對位，學習者左右移開過也一樣。
   * 自己縮放過的照同樣比例跟著縮放；keepCenter（開關側欄、排法沒變）而且不必縮放時，左右移開過的維持畫面中央的東西在中央。
   */
  function rescale({ old, now, restore, keepCenter }: { old: number; now: number; restore: Restore; keepCenter: boolean }): void {
    const zoomed = cam.s !== auto.s && !(sheets.isPhone() && ownScale !== null);
    const panned = Math.abs(cam.x - auto.x) > DRIFT;
    const scale = followScale();
    if (!zoomed && !(keepCenter && panned && scale === cam.s)) return realign(restore);
    const k = scale / auto.s;
    cam.x = now / 2 - (old / 2 - cam.x) * k;
    auto = { x: now / 2 - (old / 2 - auto.x) * k, s: scale };
    if (zoomed) cam.s *= k;
    restore();
  }
  /** 對齊一塊白板的頂端，還沒套用到畫面。 */
  function toBoard(name: string, column: FocusColumn = 'main'): void {
    const sp = sheets.get(name);
    if (!sp) return;
    cam.s = followScale(name);
    cam.x = targetX(name, column);
    cam.y = area.safeTop() - sp.top * cam.s;
    board = name;
    settle();
  }
  /**
   * 上下超出可視區（頂部控制列與底部面板之間）時，鏡頭跟過去。
   * keepTop：比可視區還高的元素只捲到它的頂端貼齊控制列為止（剛寫上去時先看開頭）。
   */
  function revealY(box: Box, { keepTop = false } = {}): void {
    let dy = 0;
    if (box.bottom > area.safeBottom()) {
      dy = box.bottom - area.safeBottom();
      if (keepTop) dy = Math.min(dy, Math.max(0, box.top - area.safeTop()));
    } else if (box.top < area.safeTop()) dy = box.top - area.safeTop();
    cam.y -= dy;
  }

  /** 一塊內容都看不到時，把最近的那一塊拉回來，露出 KEEP。 */
  function keepInSight(): void {
    const top = area.safeTop() + KEEP_TOP;
    const bottom = Math.max(top, area.safeBottom() - KEEP);
    const over = (low: number, high: number, from: number, to: number): number => (high < from ? from - high : low > to ? to - low : 0);
    const moves = [...world.querySelectorAll<HTMLElement>('.wb-item')].map((el) => screenBox(el))
      .map((b) => ({ x: over(b.left, b.right, KEEP, area.width() - KEEP), y: over(b.top, b.bottom, top, bottom) }));
    if (!moves.length) return;
    const nearest = moves.reduce((a, b) => (Math.hypot(b.x, b.y) < Math.hypot(a.x, a.y) ? b : a));
    pulledBack = nearest.x !== 0 || nearest.y !== 0;
    cam.x += nearest.x;
    cam.y += nearest.y;
  }
  /** 學習者把鏡頭移到這裡。 */
  function moveTo(x: number, y: number): void {
    cam.x = x;
    cam.y = y;
    keepInSight();
  }
  /** 學習者以 (cx, cy) 為中心縮放 f 倍；沒給就是白板區正中央。 */
  function zoom(f: number, cx = area.width() / 2, cy = area.height() / 2): void {
    const s = Math.min(3, Math.max(0.1, cam.s * f));
    cam.x = cx - ((cx - cam.x) / cam.s) * s;
    cam.y = cy - ((cy - cam.y) / cam.s) * s;
    cam.s = s;
    if (sheets.isPhone()) ownScale = s;
    keepInSight();
  }

  const now: Readonly<typeof cam> = cam;
  return {
    /** 現在的位置與縮放；只能看，要改用下面的函式。 */
    now,
    board: (): string | null => board,
    /** 忘記現在在哪塊白板：下次移到焦點時重新對齊那塊的頂端。 */
    leave(): void { board = null; },
    /** 說明鏡頭其實就在這塊白板上，不用重新對齊。 */
    stayOn(name: string): void { board = name; },
    /** 縮放跟自動對位時一樣。 */
    isAutoScale: (): boolean => cam.s === auto.s,
    pulledBack: (): boolean => pulledBack,
    /** 往右、往下推幾個畫面像素，還沒套用。 */
    nudge(dx: number, dy: number): void { cam.x += dx; cam.y += dy; },
    /** 左右對到這一欄，還沒套用。 */
    centerOn(name: string, column: FocusColumn): void { cam.x = targetX(name, column); },
    /** 鏡頭所在白板的板書左緣在畫面上的位置。 */
    textLeft: (): number | null => {
      const sp = here();
      return sp ? (sp.left + COLUMNS.main[0]) * cam.s + cam.x : null;
    },
    apply, shift, titleTop, followScale, screenBox, anchorAt, settle, realign, rescale, toBoard, revealY, moveTo, zoom,
  };
}
export type Camera = ReturnType<typeof createCamera>;
