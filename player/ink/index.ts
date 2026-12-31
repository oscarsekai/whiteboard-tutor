// 內容：畫過的東西的登記表，以及一條指令怎麼變成白板上的東西。
// 畫過什麼只有這裡能改。放在哪裡由白板區決定；誰先誰後、講解多長由播放順序決定。
import { parseBoard, plainText } from '../../shared/board/board.ts';
import { isPlaceholder } from '../../shared/board/interactive.ts';
import type { BoardCommand, Target } from '../../shared/lesson.ts';
import { isQuestionNote, nonEmpty } from '../../shared/rules.ts';
import { h } from '../dom.ts';
import type { FigureStage, PictureState } from '../figures/figure.ts';
import type { View } from '../view/index.ts';
import { createFigures } from './figures.ts';
import type { Drawn, Item } from './item.ts';
import { drawMark } from './marks.ts';
import { buildBoard, typewriter } from './text.ts';

export interface InkOptions extends Omit<FigureStage, 'targetOf' | 'onWidgetWheel'> {
  view: View;
  /** 中止時停掉每張圖還在跑的東西。 */
  signal: AbortSignal;
  /** 板書每秒寫幾個字。 */
  wcps: number;
  /** 下課了沒。 */
  isEnded(): boolean;
}
/** 找到的一塊：target 是點它發問時要交給老師的。 */
export interface Found { el: HTMLElement; target(): Target }

/** 建立內容。 */
export function createInk({ view, signal, wcps, isEnded, ...options }: InkOptions) {
  const { words, speed } = options;
  const items = new Map<string, Item>(); // 內容的 id → 那一塊
  const dropped: BoardCommand[] = []; // 下課時拿掉的占位；下課沒送成功時放回去
  /** 點到的是哪一塊：excerpt 是那塊的字或圖的說明，會交給老師，不能是空的。 */
  function targetOf(cmd: BoardCommand): Target {
    const note = cmd.do === 'note';
    const text = note ? Array.from(plainText(String(cmd.html ?? ''))).slice(0, 80).join('') : cmd.caption;
    return { board: String(cmd.board), id: String(cmd.id), excerpt: nonEmpty(text) ? text : note ? words.thisNote : words.thisFigure };
  }
  const figures = createFigures({ ...options, targetOf, onWidgetWheel: view.wheelInside });

  function newItem(cmd: BoardCommand): Item {
    const note = cmd.do === 'note';
    const el = note ? h('div', { class: 'wb-item wb-text' }) : h('figure', { class: 'wb-item wb-figure' });
    el.classList.toggle('is-question', isQuestionNote(cmd));
    el.dataset.id = String(cmd.id);
    // 只放過占位的白板下課時會整塊拿掉，標題還記在占位上
    const title = cmd.title ?? dropped.find((c) => c.board === cmd.board)?.title ?? cmd.board;
    const column = !note ? 'visual' : cmd.place === 'recap' ? 'notes' : 'main';
    view.put(el, { board: String(cmd.board), title: String(title), column, turn: cmd.turn });
    const it: Item = { el, cmd, root: null, circles: [] };
    items.set(String(cmd.id), it);
    return it;
  }
  /** 這條指令要畫在哪一塊：沒有就新放一塊到白板上，有就清空那一塊，原本的標記一起移除；都還沒有內容。 */
  function itemFor(cmd: BoardCommand): Item {
    const it = items.get(String(cmd.id)) ?? newItem(cmd);
    figures.clear(it);
    it.el.replaceChildren();
    it.circles = [];
    it.cmd = cmd;
    return it;
  }
  function drawNote(cmd: BoardCommand): Drawn {
    const it = itemFor(cmd);
    const body = h('div', { class: 'wb-board' });
    it.root = parseBoard(String(cmd.html ?? '')).root;
    buildBoard(it.root, body);
    it.el.append(body);
    return { el: it.el, animate: () => [typewriter(it.el, body, wcps * speed())] };
  }
  function drawContent(cmd: BoardCommand, silent: boolean): Drawn | null {
    const on = items.get(String(cmd.do === 'mark' ? cmd.on : cmd.id));
    switch (cmd.do) {
      case 'note': return drawNote(cmd);
      case 'show':
        if (isPlaceholder(cmd) && isEnded()) {
          dropped.push(cmd);
          return null;
        }
        return figures.draw(itemFor(cmd), silent);
      case 'step': return on ? figures.step(on, { ...Object(cmd.step) }, silent) : null;
      case 'mark': return on ? drawMark(on, cmd, speed()) : null;
      default: return null;
    }
  }
  /** 畫上一條指令的最終樣子並排好列；silent 是不會再播進場動畫。 */
  function place(cmd: BoardCommand, silent: boolean): Drawn | null {
    const drawn = drawContent(cmd, silent);
    // 內容放好就排一次列：鏡頭跟隨要量到排好的位置（之後長高由白板區重排）
    if (drawn) view.put(drawn.el);
    return drawn;
  }
  /** 圈選照文字現在的位置重畫（文字重新折行之後）。 */
  function relayout(): void {
    for (const it of items.values()) for (const c of it.circles) c.layout();
  }
  document.fonts.addEventListener('loadingdone', relayout, { signal });
  // loadingdone 要等全部字型都到；字型是一段一段到的，每到一個文字就可能重新折行，圈選要馬上跟上
  for (const face of document.fonts) {
    face.loaded.then(() => { if (!signal.aborted) relayout(); }, () => {}); // 載入失敗時文字沒有變
  }
  signal.addEventListener('abort', () => { for (const it of items.values()) figures.clear(it); });

  // ---- 對外的功能 ----
  /** 直接畫成最終的樣子，沒有進場動畫；會改到登記表。 */
  const apply = (cmd: BoardCommand): void => { place(cmd, true); };
  return {
    apply, relayout,
    /** 把一條指令畫上白板，會改到登記表。沒東西可畫時回傳 null。 */
    draw: (cmd: BoardCommand): Drawn | null => place(cmd, false),
    /** 插圖的狀態變了：記下來，白板上正在顯示這張圖時換上去。 */
    setAsset: (key: string, state: PictureState): void => figures.setPicture(key, state, [...items.values()]),
    /** 收掉還沒做好的互動圖占位（下課了）；只有占位的白板整塊拿掉。 */
    dropPlaceholders(): void {
      for (const [id, it] of items) {
        if (!isPlaceholder(it.cmd)) continue;
        dropped.push(it.cmd);
        items.delete(id);
        view.remove(it.el);
      }
    },
    /** 把收掉的占位放回白板（下課沒送成功）。 */
    restorePlaceholders(): void {
      for (const cmd of dropped.splice(0)) if (!items.has(String(cmd.id))) apply(cmd);
    },
    /** 找第一塊符合的內容：match 看的是畫它的那條指令。不改任何東西。 */
    find(match: (cmd: BoardCommand) => boolean): Found | null {
      const it = [...items.values()].find(({ cmd }) => match(cmd));
      return it ? { el: it.el, target: () => targetOf(it.cmd) } : null;
    },
    canWalk: figures.canWalk,
    /** 這張圖的一句講解被跳過。 */
    skipWalk(id: unknown): void {
      const it = items.get(String(id));
      if (it) figures.skipWalk(it);
    },
    /** 重新整理時直接畫好的圖：變成講完的樣子。 */
    settleWalk(id: unknown): void {
      const it = items.get(String(id));
      if (it) figures.settleWalk(it);
    },
  };
}
export type Ink = ReturnType<typeof createInk>;
