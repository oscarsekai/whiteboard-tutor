// 白板與欄位：開一塊白板、放進一塊內容、照寬度換排法、列對齊。鏡頭怎麼跟著移由外面接。
import { h } from '../dom.ts';
import { arrangement, PHONE_MAX, rowMargins, sheetSpots, type Arrangement, type Column, type FocusColumn } from './layout.ts';

export interface Sheet {
  name: string; el: HTMLElement; cols: Record<Column, HTMLElement>; left: number; top: number;
  /** 有幾列、最後一列是哪一回合的。 */
  rows: number; rowTurn: number | null;
  /** 上次量到的今日重點高度。 */
  notesHeight: number;
}
/** 放在哪裡：還沒有那塊白板就開一塊，標題是 title。 */
export interface Place { board: string; title: string; column: Column; turn: number }

/** main 與 visual 按回合排成一列一列。 */
const ROW_COLUMNS = ['main', 'visual'] as const;

export const isQuestion = (el: Element): boolean => el.classList.contains('is-question');
export const columnOf = (el: HTMLElement): FocusColumn => {
  if (isQuestion(el)) return 'question';
  const column = el.closest<HTMLElement>('.wb-col')?.dataset.column;
  return column === 'visual' || column === 'notes' ? column : 'main';
};
/** 這一欄裡排成列的內容。 */
export const rowItems = (col: HTMLElement): HTMLElement[] =>
  [...col.children].filter((el): el is HTMLElement => el instanceof HTMLElement && el.dataset.row !== undefined);

export interface SheetsOptions {
  world: HTMLElement;
  /** 掛排法的 class。 */
  root: HTMLElement;
  signal: AbortSignal;
  /** 白板區的寬度。 */
  width(): number;
  /** 多了、拿掉一塊白板。 */
  onBoard(board: string, title: string): void;
  onBoardGone(board: string): void;
  /** 換到或離開手機寬度；一開始也會呼叫。 */
  onPhone(phone: boolean): void;
  /** 換了排法，文字可能重新折行。 */
  onRearrange(): void;
  /** 一塊白板被推動了（畫布上的距離）。 */
  onShift(sheet: Sheet, dx: number, dy: number): void;
  /** 今日重點排在上面、長高了，把板書往下推。 */
  onPushed(sheet: Sheet, grown: number): void;
  /** 裡面的內容長高、重新對齊好了；白板本身的大小變了、重新排好了。 */
  onRowsSettled(): void;
  onSheetsSettled(): void;
}

export function createSheets(options: SheetsOptions) {
  const { world, root, signal, width, onBoard, onBoardGone, onPhone, onRearrange, onShift, onPushed } = options;
  const sheets = new Map<string, Sheet>();
  let phone: boolean | null = null; // 第一次 arrange 才知道
  let arranged = '';
  const shape = (): Arrangement => arrangement(width(), phone === true);

  /** 換到或離開手機寬度。 */
  function checkPhone(): void {
    const now = window.matchMedia(`(max-width: ${PHONE_MAX}px)`).matches;
    if (now === phone) return;
    phone = now;
    root.classList.toggle('is-phone', now);
    onPhone(now);
  }
  /** 照白板區的寬度決定排法；排法或一欄的寬度換了就馬上重排，回傳有沒有換。 */
  function arrange(): boolean {
    const now = shape();
    const key = JSON.stringify(now);
    if (key === arranged) return false;
    arranged = key;
    root.classList.toggle('is-notes-top', now.notesOnTop);
    root.classList.toggle('is-one-column', now.oneColumn);
    root.style.setProperty('--wb-question-width', `${now.questionWidth}px`);
    for (const sp of sheets.values()) {
      layoutRows(sp);
      sp.notesHeight = sp.cols.notes.offsetHeight;
    }
    layoutSheets();
    onRearrange();
    return true;
  }
  /** 一塊白板裡的列對齊（rowMargins）；元素長高（字型載入、圖換上、改寫）時整塊重排。 */
  function layoutRows(sp: Sheet): void {
    const lists = { main: rowItems(sp.cols.main), visual: rowItems(sp.cols.visual) };
    const measure = (list: HTMLElement[]) =>
      list.map((el) => ({ row: Number(el.dataset.row), height: el.offsetHeight, question: isQuestion(el) }));
    const margins = rowMargins({ main: measure(lists.main), visual: measure(lists.visual) }, sp.rows, shape().oneColumn);
    for (const c of ROW_COLUMNS) lists[c].forEach((el, i) => { el.style.marginTop = `${margins[c][i]}px`; });
  }
  /** 白板長高或變寬（寫了今日重點）時重排。 */
  function layoutSheets(): void {
    const list = [...sheets.values()];
    const spots = sheetSpots(list.map(({ el }) => ({ width: el.offsetWidth, height: el.offsetHeight })));
    list.forEach((sp, i) => {
      const { left, top } = spots[i];
      if (sp.left === left && sp.top === top) return;
      onShift(sp, left - sp.left, top - sp.top);
      Object.assign(sp, { left, top });
      sp.el.style.left = `${left}px`;
      sp.el.style.top = `${top}px`;
    });
  }
  const sheetObserver = new ResizeObserver(() => {
    layoutSheets();
    options.onSheetsSettled();
  });
  function ensure(name: string, title: string): Sheet {
    const old = sheets.get(name);
    if (old) return old;
    const column = (c: Column) => h('div', { class: `wb-col wb-${c}`, 'data-column': c });
    const cols = { main: column('main'), visual: column('visual'), notes: column('notes') };
    const header = h('header', { class: 'wb-space-title', text: title });
    const el = h('section', { class: 'wb-space', 'data-board': name }, header, cols.main, cols.visual, cols.notes);
    world.append(el);
    const sp: Sheet = { el, cols, left: 0, top: 0, name, rows: 0, rowTurn: null, notesHeight: 0 };
    sheets.set(name, sp);
    layoutSheets();
    sheetObserver.observe(el);
    onBoard(name, title);
    return sp;
  }
  function holdBelowNotes(sp: Sheet): void {
    const grown = sp.cols.notes.offsetHeight - sp.notesHeight;
    sp.notesHeight = sp.cols.notes.offsetHeight;
    if (grown && shape().notesOnTop) onPushed(sp, grown);
  }
  const rowObserver = new ResizeObserver((entries) => {
    const names = entries.map((e) => (e.target instanceof HTMLElement ? e.target.dataset.board : undefined));
    for (const name of new Set(names)) {
      const sp = name === undefined ? undefined : sheets.get(name);
      if (!sp) continue;
      layoutRows(sp);
      holdBelowNotes(sp);
    }
    options.onRowsSettled();
  });
  /** 把新的一塊放進它那一欄；這回合第一次在這塊白板放 main／visual 時，開新的一列。 */
  function insert(sp: Sheet, el: HTMLElement, { column, turn }: Place): void {
    el.dataset.board = sp.name;
    if (column !== 'notes') {
      if (sp.rowTurn !== turn || !sp.rows) {
        sp.rows += 1;
        sp.rowTurn = turn;
      }
      el.dataset.row = String(sp.rows - 1);
    }
    // 題目先到、後面還有同一回合的板書時，板書插在題目前面
    const after = column === 'main' && !isQuestion(el)
      && rowItems(sp.cols.main).find((c) => isQuestion(c) && c.dataset.row === el.dataset.row);
    if (after) after.before(el);
    else sp.cols[column].append(el);
    rowObserver.observe(el);
  }
  signal.addEventListener('abort', () => {
    sheetObserver.disconnect();
    rowObserver.disconnect();
    root.style.removeProperty('--wb-question-width');
    root.classList.remove('is-phone', 'is-notes-top', 'is-one-column');
  });

  // ---- 對外的功能 ----
  /** 拿掉一塊內容；那塊白板空了就整塊拿掉，回傳它的名稱。 */
  function remove(el: HTMLElement): string | null {
    const sp = of(el);
    el.remove();
    if (!sp) return null;
    if (Object.values(sp.cols).some((col) => col.childElementCount)) {
      layoutRows(sp);
      return null;
    }
    sp.el.remove();
    sheets.delete(sp.name);
    onBoardGone(sp.name);
    layoutSheets();
    return sp.name;
  }
  /** 放上一塊內容，並重新對齊那塊白板；已經放上的只重新對齊，place 可以不給。 */
  function put(el: HTMLElement, place?: Place): void {
    if (place && !el.dataset.board) insert(ensure(place.board, place.title), el, place);
    const sp = of(el);
    if (sp) layoutRows(sp);
  }
  /** 這一塊在哪塊白板上。 */
  const of = (el: HTMLElement): Sheet | undefined => sheets.get(el.dataset.board ?? '');
  return {
    put, remove, of, shape, arrange, checkPhone,
    get: (name: string | null): Sheet | undefined => (name === null ? undefined : sheets.get(name)),
    all: (): Sheet[] => [...sheets.values()],
    hasNotes: (name: string | null): boolean => ((name === null ? undefined : sheets.get(name))?.cols.notes.childElementCount ?? 0) > 0,
    isPhone: (): boolean => phone === true,
  };
}
export type Sheets = ReturnType<typeof createSheets>;
