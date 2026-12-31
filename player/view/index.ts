// 白板區：把白板與欄位、鏡頭、跟隨、拖曳接起來，並照上方按鈕、底部面板、視窗大小重排。
// 鏡頭在哪裡、有沒有在跟著老師、是不是手機寬度，都只有這個資料夾能改。
import { h } from '../dom.ts';
import { openArea } from './area.ts';
import { createCamera, TITLE_H } from './camera.ts';
import { listenDrag, type DragOptions } from './drag.ts';
import { createFollow } from './follow.ts';
import type { FrameWheel } from './frame/index.ts';
import { menuLift } from './layout.ts';
import { createSheets, type Place, type SheetsOptions } from './sheets.ts';
import { stickVisuals } from './sticky.ts';

// 按鈕放大時行首離畫面左緣多遠；底部面板的字最多跟著大到幾倍
const TEXT_MARGIN = 12;
const TEXT_MAX = 1.5;

export interface ViewOptions extends Pick<DragOptions, 'onPress' | 'onTap' | 'onHover'>,
  Pick<SheetsOptions, 'onBoard' | 'onBoardGone' | 'onPhone' | 'onRearrange'> {
  /** 「跟我來」按鈕的字。 */
  followLabel: string;
  /** 掛排法的 class。 */
  root: HTMLElement;
  /** 側欄以外的整個畫面。 */
  stage: HTMLElement;
  /** 蓋在白板上的控制列與底部面板，只用來量可視範圍。 */
  topLeft: HTMLElement; topRight: HTMLElement; dock: HTMLElement;
  /** 中止時自己拿掉監聽與 class。 */
  signal: AbortSignal;
  /** 正在播哪一回合。 */
  playingTurn(): number;
  /** 縮放變成百分之幾了。 */
  onZoom(percent: number): void;
  /** 鏡頭或內容動了；away 是移到別處，滑鼠下面已經是別的內容。 */
  onMove(away: boolean): void;
}

/** 建立白板區。全部放進頁面之後要呼叫一次 resize()。 */
export function createView(options: ViewOptions) {
  const { root, stage, topLeft, topRight, dock, signal, onMove } = options;
  const world = h('div', { class: 'wb-world' });
  const shade = h('div', { class: 'wb-top-shade' });
  const viewport = h('div', { class: 'wb-viewport' }, world, shade);
  const area = openArea({ stage, viewport, topLeft, topRight, dock });

  // ---- 接線 ----
  const { onBoard, onBoardGone, onPhone, onRearrange } = options;
  const sheets = createSheets({
    world, root, signal, width: area.width, onBoard, onBoardGone, onPhone, onRearrange,
    // 鏡頭所在的白板被推動時，鏡頭跟著平移，畫面上看起來不動
    onShift(sheet, dx, dy) {
      if (sheet.name === camera.board()) camera.shift(-dx * camera.now.s, -dy * camera.now.s);
    },
    // 學習者自己捲到下面在看的，今日重點長高時鏡頭跟著平移，畫面不跳
    onPushed(sheet, grown) {
      const scrolledPast = (camera.titleTop() ?? 0) < area.safeTop() - TITLE_H * camera.now.s;
      if (!follow.isFollowing() && sheet.name === camera.board() && scrolledPast) camera.shift(0, -grown * camera.now.s);
    },
    onRowsSettled: () => stick(),
    onSheetsSettled() {
      stick();
      onMove(false);
    },
  });
  const camera = createCamera({
    world, area, sheets,
    focusColumn: (board) => follow.columnOn(board),
    onApplied(animate) {
      if (camera.isAutoScale() && camera.now.s <= 1) setText(1); // 鏡頭回到自動的大小，面板的字也回來
      options.onZoom(Math.round(camera.now.s * 100));
      stick();
      onMove(animate);
      follow.updateButton();
    },
  });
  const follow = createFollow({ label: options.followLabel, sheets, camera, area, playingTurn: options.playingTurn });
  const stick = (): void => stickVisuals({ sheets, camera, area });
  /** 底部面板的字放大到幾倍。 */
  function setText(k: number): void {
    root.style.setProperty('--wb-text', String(k));
    root.classList.toggle('is-text-larger', k > 1);
  }

  // ---- 照按鈕、面板、視窗重排 ----
  let cornerMenu: HTMLElement | null = null; // clearDock 收到的選單；收起時不占寬度
  function placeMenu(): void {
    if (!cornerMenu?.offsetWidth) return;
    cornerMenu.style.setProperty('--wb-lift', '0px');
    cornerMenu.style.setProperty('--wb-lift', `${menuLift(cornerMenu.getBoundingClientRect(), dock.getBoundingClientRect())}px`);
  }
  let barsBottom = 0; // 上次量到的 safeTop
  let stageWidth = 0; // 上次排版時白板區的寬度
  /**
   * 上方兩邊各自排版：左邊放不下就換行，不擠到右邊。
   * 高度或視窗大小（resized）變了之後，標題不能只被按鈕蓋住一部分：往下移到整個露出；已經整個捲走的不動。
   * 學習者自己移開的鏡頭照他放的，只有原本露出的標題會跟著移。
   */
  function fitBars({ resized = false, bySide = false } = {}): void {
    const old = stageWidth;
    const onBoardNow = sheets.get(camera.board()) !== undefined;
    const restore = onBoardNow ? camera.anchorAt(barsBottom) : null;
    sheets.checkPhone();
    stageWidth = stage.clientWidth;
    const rearranged = sheets.arrange();
    const before = barsBottom;
    const titleAt = camera.titleTop();
    const wasClear = before > 0 && titleAt !== null && titleAt >= before - 8; // 8 是 safeTop 多留的
    topLeft.style.maxWidth = `${stageWidth - topRight.offsetWidth - topLeft.offsetLeft - 26}px`; // 右側 16px，中間 10px
    barsBottom = area.safeTop();
    shade.style.height = `${barsBottom}px`;
    placeMenu();
    if (!before) return camera.apply(false);
    if (!resized && barsBottom === before) return;
    const widthChanged = stageWidth !== old;
    if (resized && restore && (widthChanged || follow.isFollowing())) {
      if (widthChanged) camera.rescale({ old, now: stageWidth, restore, keepCenter: bySide && !rearranged });
      if (follow.isFollowing()) follow.moveToFocus(false);
      camera.apply(false);
    }
    const top = camera.titleTop();
    const covered = top !== null && top < barsBottom && top + TITLE_H * camera.now.s > 0;
    if (covered && (wasClear || follow.isFollowing())) {
      camera.nudge(0, barsBottom - top);
      camera.apply(!resized);
    } else {
      stick();
      follow.updateButton();
    }
  }
  let dockWidth = 0;
  const dockObserver = new ResizeObserver(() => {
    placeMenu();
    stick();
    // 視窗變窄變寬時面板也會變：那時由 fitBars 決定位置，這裡只管面板展開
    const resized = dockWidth > 0 && dock.offsetWidth !== dockWidth;
    dockWidth = dock.offsetWidth;
    if (resized) follow.updateButton();
    else follow.avoidDock();
  });
  dockObserver.observe(dock);
  const barsObserver = new ResizeObserver(() => fitBars());
  for (const bar of [topLeft, topRight]) barsObserver.observe(bar);
  window.addEventListener('resize', () => fitBars({ resized: true }), { signal });

  // ---- 學習者自己移動鏡頭：停止跟隨 ----
  /** 以 (x, y) 為中心縮放 f 倍；沒給就是白板區正中央。 */
  function zoom(f: number, x?: number, y?: number): void {
    camera.zoom(f, x, y);
    follow.suspend();
    camera.apply(false);
  }
  function scroll({ dx, dy, zoom: zooming, x, y }: FrameWheel): void {
    if (zooming) return zoom(Math.exp(-dy * 0.01), x, y);
    camera.moveTo(camera.now.x - dx, camera.now.y - dy);
    follow.suspend();
    camera.apply(false);
  }
  listenDrag({
    viewport, signal, onPress: options.onPress, onTap: options.onTap, onHover: options.onHover,
    from: () => camera.now,
    onStart() {
      onMove(true);
      follow.suspend();
    },
    onDrag(x, y) {
      camera.moveTo(x, y);
      camera.apply(false);
    },
    // 捏合時瀏覽器送 ctrlKey
    onWheel: (e) => scroll({ dx: e.deltaX, dy: e.deltaY, zoom: e.ctrlKey || e.metaKey, x: e.clientX - area.left(), y: e.clientY }),
  });
  signal.addEventListener('abort', () => {
    dockObserver.disconnect();
    barsObserver.disconnect();
    root.style.removeProperty('--wb-text');
    root.classList.remove('is-text-larger');
  });

  // ---- 對外的功能 ----
  return {
    el: viewport,
    followBtn: follow.button,
    /** 放上一塊內容，並重新對齊那塊白板；已經放上的只重新對齊，place 可以不給。 */
    put: (el: HTMLElement, place?: Place): void => sheets.put(el, place),
    /** 拿掉一塊內容；那塊白板空了就整塊拿掉，鏡頭在那裡時移到最後一塊還在的。 */
    remove(el: HTMLElement): void {
      const gone = sheets.remove(el);
      const last = sheets.all().at(-1);
      if (gone === null || gone !== camera.board() || !last) return;
      camera.toBoard(last.name);
      camera.apply(true);
    },
    follow: follow.follow,
    restore: follow.restore,
    resume: follow.resume,
    /** 跳到一塊白板的頂端，並停止跟隨。 */
    goTo(board: string): void {
      follow.suspend();
      camera.toBoard(board);
      camera.apply(true);
    },
    /** 按鈕縮放 f 倍，並停止跟隨：原本看得到行首的，放大後行首還在畫面裡；底部面板的字跟著大。 */
    zoomText(f: number): void {
      const atLeft = (camera.textLeft() ?? -1) >= 0;
      zoom(f);
      const left = camera.textLeft();
      if (atLeft && left !== null && left < TEXT_MARGIN) camera.nudge(TEXT_MARGIN - left, 0);
      setText(Math.min(TEXT_MAX, Math.max(1, camera.now.s)));
      camera.apply(false);
    },
    /** 在白板上的隔離框 frame 裡捲動或捏合：座標是框裡的。 */
    wheelInside(frame: HTMLElement, e: FrameWheel): void {
      const r = frame.getBoundingClientRect();
      scroll({ ...e, x: r.left - area.left() + e.x * camera.now.s, y: r.top + e.y * camera.now.s });
    },
    /** 打開了角落的選單：移到不蓋住底部面板的位置，開著的時候面板長高、視窗變寬變窄都會跟著重排。 */
    clearDock(menu: HTMLElement): void {
      cornerMenu = menu;
      placeMenu();
    },
    /** 照現在的寬度重新排版、對位；bySide 是側欄開關造成的，左右移開過的會留在原地。 */
    resize: ({ bySide = false } = {}): void => fitBars({ resized: true, bySide }),
    /** 量現在的可視範圍（畫面座標）：上下是控制列與底部面板之間。 */
    area: () => ({ left: area.left(), width: stage.clientWidth, top: area.safeTop(), bottom: area.safeBottom() }),
    isPhone: sheets.isPhone,
  };
}
export type View = ReturnType<typeof createView>;
