// 四種圖怎麼畫上去、怎麼進場：結構圖、函數圖、插圖、互動圖。SVG 一律先經過 view/svg.ts 清理，互動圖一律放進 view/frame 的隔離框。
import { graphProblems, graphSvg, type GraphSpec } from '../../shared/board/plot/graph.ts';
import { isInteractive, isPlaceholder } from '../../shared/board/interactive.ts';
import type { BoardCommand, Language, Target } from '../../shared/lesson.ts';
import { isPicture, pictureKey } from '../../shared/rules.ts';
import { h } from '../dom.ts';
import type { LessonWords } from '../texts.ts';
import { createWidget, type FrameWheel } from '../view/frame/index.ts';
import { sanitizeSvg } from '../view/svg.ts';
import type { Drawn, Item, Question } from './item.ts';
import { ALONG_LINE, anim, FADE_IN, hash, penFollow, shapePoint } from './pen.ts';
import { roughen } from './rough.ts';
import { DRAW_CAP_MS, drawByPen, topLayers } from './strokes.ts';

const FIGURE_MAX_W = 480;
const FADE_MS = 350;
const CURVE_MS = 600;
// 講到這一層時，在這句講解的九成時間內畫完；老師操作互動圖的一步，在前六成內移到，留一點給訊息來回
const LAYER_PART = 0.9;
const OPERATE_PART = 0.55;

/** 一張插圖的狀態：pending、ready、failed；src 是 server 的網址或內嵌的 data URI。 */
export interface PictureState { status: string; src: string | null }

export interface FiguresOptions {
  language: Language; words: LessonWords;
  /** 上課中；複習包是 false。 */
  live: boolean;
  /** 複習包這一頁的 nonce。 */
  frameNonce?: string;
  pictures?: Record<string, PictureState>;
  /** 學習者選的速度倍數。 */
  speed(): number;
  targetOf(cmd: BoardCommand): Target;
  /** 有一塊變成互動圖。 */
  onWidget(): void;
  /** 學習者在互動圖裡按下、滑鼠移進去、捲動；白板區收不到這些。 */
  onWidgetTouch(): void;
  onWidgetEnter(): void;
  onWidgetWheel(frame: HTMLElement, e: FrameWheel): void;
  /** 按了互動圖的「問老師」。 */
  onQuestion(question: Question): void;
  /** 那張圖的數值變了，或不再是互動圖。 */
  onQuestionChange(question: Question): void;
}

/** viewBox 的寬度；讀不到時當成 680（函數圖的固定寬度）。 */
function viewBoxWidth(svg: SVGSVGElement): number {
  const n = (svg.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number);
  return n.length === 4 && n[2] > 0 ? n[2] : 680;
}
function addCaption(it: Item, text: unknown): void {
  if (typeof text === 'string' && text) it.el.append(h('figcaption', { text }));
}
function putSvg(it: Item, svg: SVGSVGElement | null): void {
  if (!svg) return;
  svg.style.width = `${Math.min(FIGURE_MAX_W, viewBoxWidth(svg))}px`;
  it.el.append(svg);
}
const svgIn = (it: Item): SVGSVGElement | null => it.el.querySelector('svg');

export function createFigures(options: FiguresOptions) {
  const { language, words, live, speed, targetOf } = options;
  const fadeIn = (it: Item) => anim(it.el, FADE_IN, FADE_MS / speed());

  // ---- 結構圖 ----
  /** 放上結構圖，再換成手繪版；回傳換好的 Promise。沒有可用的 SVG 時回傳 null。 */
  function putDiagram(it: Item, markup: unknown): Promise<void> | null {
    const svg = typeof markup === 'string' ? sanitizeSvg(markup) : null;
    if (!svg) return null;
    putSvg(it, svg);
    return roughen(svg, hash(`${it.cmd.id}:${it.cmd.turn}`)).then((out) => {
      if (!out || !svg.isConnected) return;
      out.style.width = svg.style.width;
      svg.replaceWith(out);
    });
  }
  function drawSketch(it: Item, silent: boolean): Drawn {
    const { el, cmd } = it;
    const rough = putDiagram(it, cmd.svg);
    addCaption(it, cmd.caption);
    const animate: Drawn['animate'] = ({ later }) => {
      const shown = svgIn(it);
      if (!shown) return [fadeIn(it)];
      // 先畫不在 data-layer 群組裡的，接著最外層的群組照順序畫；配了講解、還沒講到的群組（later）先藏著
      const layers = topLayers(shown);
      const now = layers.filter((g) => !later.has(g.dataset.layer));
      for (const g of layers) if (!now.includes(g)) g.style.opacity = '0';
      const parts = [{ root: shown, skip: new Set(layers) }, ...now.map((root) => ({ root }))];
      return [drawByPen(el, parts, { speed: speed(), maxMs: DRAW_CAP_MS / speed() })];
    };
    if (silent || !rough) return { el, animate };
    // 等手繪版換好再進場；等的時候先藏起來，不閃一下原圖
    el.style.visibility = 'hidden';
    return { el, ready: rough.then(() => { el.style.visibility = ''; }), animate };
  }
  /** 講到這一層了：把它畫出來。 */
  function drawLayer(it: Item, layerName: unknown): Drawn | null {
    const shown = svgIn(it);
    const root = shown && topLayers(shown).find((g) => g.dataset.layer === layerName);
    if (!root) return null;
    root.style.opacity = '';
    return { el: it.el, animate: ({ ms }) =>
      [drawByPen(it.el, [{ root }], { speed: speed(), maxMs: ms === null ? DRAW_CAP_MS / speed() : ms * LAYER_PART })] };
  }

  // ---- 函數圖：維持精確的程式繪製，不換成手繪版 ----
  function drawPlot(it: Item): Drawn {
    const { el, cmd } = it;
    // 繞過驗證寫進檔案的不合格函數圖不畫，只留說明
    if (!graphProblems(cmd.plot).length) {
      putSvg(it, sanitizeSvg(graphSvg(cmd.plot as GraphSpec, `wbg-${hash(String(cmd.id))}-${cmd.turn}-${cmd.n}`)));
    }
    addCaption(it, cmd.caption);
    return { el, animate() {
      const shown = svgIn(it);
      if (!shown) return [fadeIn(it)];
      const each = CURVE_MS / speed();
      const curves = [...shown.querySelectorAll<SVGGeometryElement>('.wb-curve')];
      const motions = curves.map((c, i) => anim(c, ALONG_LINE, each, each * i, 'ease-in-out'));
      if (curves.length) motions.push(penFollow(el, each * curves.length, (p) => {
        const k = Math.min(curves.length - 1, Math.floor(p * curves.length));
        const { x, y } = curves[k].getPointAtLength(curves[k].getTotalLength() * (p * curves.length - k));
        return shapePoint(el, curves[k], x, y);
      }));
      const points = shown.querySelector('.wb-points');
      if (points) motions.push(anim(points, FADE_IN, 300 / speed(), each * curves.length));
      return motions;
    } };
  }

  // ---- 插圖 ----
  const pictures = new Map(Object.entries(options.pictures ?? {}));
  function renderPicture(it: Item, { fade = false } = {}): void {
    const { cmd } = it;
    const state = pictures.get(pictureKey(cmd));
    it.el.replaceChildren();
    const box = h('div', { class: 'wb-illus' });
    if (state?.status === 'ready' && state.src) {
      const img = h('img', { src: state.src, alt: typeof cmd.caption === 'string' ? cmd.caption : '' });
      box.append(img);
      box.classList.add('is-ready');
      if (fade) anim(img, FADE_IN, 400, 0, 'ease-out');
    } else if (state?.status === 'failed' || state?.status === 'ready' || (!live && !state)) {
      // 複習包不會再收到狀態更新：沒生成的照失敗顯示
      box.classList.add('is-failed');
      box.append(h('div', { class: 'wb-illus-failed', text: words.pictureFailed }));
    } else {
      box.classList.add('is-pending');
      box.append(h('div', { class: 'wb-drawing-badge', text: words.drawing }));
    }
    it.el.append(box);
    addCaption(it, cmd.caption);
  }

  // ---- 互動圖 ----
  function markInteractive(it: Item): void {
    it.el.classList.add('is-interactive');
    options.onWidget();
  }
  function renderPlaceholder(it: Item): void {
    markInteractive(it);
    it.el.append(h('div', { class: 'wb-widget-pending' }, h('div', { class: 'wb-drawing-badge', text: words.makingWidget })));
    addCaption(it, it.cmd.caption);
  }
  /** 這張圖不再是互動圖（換成靜態圖、被改寫）：不再收它的訊息，附著的也收掉。 */
  function clearWidget(it: Item): void {
    const { widget, question } = it;
    it.widget = null;
    it.question = null;
    it.el.classList.remove('is-interactive');
    if (question) options.onQuestionChange(question);
    widget?.dispose();
  }
  function drawWidget(it: Item, silent: boolean): Drawn {
    const { el, cmd } = it;
    const widget = createWidget(cmd, {
      language, nonce: options.frameNonce,
      onReport() {
        askBtn.disabled = false;
        options.onQuestionChange(question);
      },
      onTouch: options.onWidgetTouch,
      onWheel: (e) => options.onWidgetWheel(widget.frame, e),
      onFail() {
        clearWidget(it);
        el.replaceChildren();
        void putDiagram(it, cmd.svg);
        addCaption(it, words.widgetFailed(String(cmd.caption ?? '')));
      },
    });
    // 有回報之後才按得到「問老師」，所以送出時一定有數值
    const current = () => widget.current() ?? { values: {}, state: '' };
    const question: Question = { target: () => targetOf(cmd), current, alive: () => it.widget === widget };
    const askBtn = h('button', { class: 'wb-widget-ask', text: words.askTeacher, disabled: '', onclick: () => {
      widget.touch();
      options.onQuestion(question);
    } });
    widget.frame.addEventListener('pointerenter', options.onWidgetEnter);
    it.widget = widget;
    it.question = question;
    markInteractive(it);
    const card = h('div', { class: 'wb-widget' }, widget.frame);
    if (live) card.append(h('div', { class: 'wb-widget-foot' }, h('span', { text: words.widgetHint }), askBtn));
    el.append(card);
    addCaption(it, cmd.caption);
    if (silent) widget.finish();
    return { el, animate: () => [fadeIn(it), widget.untilReady()] };
  }
  /** 老師操作互動圖的一步。 */
  function operate(it: Item, set: unknown, silent: boolean): Drawn | null {
    const { el, widget } = it;
    if (!widget) return null;
    if (silent) widget.finish();
    return { el, animate: ({ ms }) => [widget.operate({ ...Object(set) }, (ms ?? 0) * OPERATE_PART)] };
  }

  return {
    clearWidget, drawLayer, operate,
    /** 把圖畫進已經清空的一塊；silent 是不會再播進場動畫。 */
    draw(it: Item, silent: boolean): Drawn {
      const { el, cmd } = it;
      const faded: Drawn = { el, animate: () => [fadeIn(it)] };
      if (isPlaceholder(cmd)) {
        renderPlaceholder(it);
        return faded;
      }
      if (isInteractive(cmd)) return drawWidget(it, silent);
      if (isPicture(cmd)) {
        renderPicture(it);
        return faded;
      }
      if (cmd.as === 'sketch') return drawSketch(it, silent);
      if (cmd.as === 'plot') return drawPlot(it);
      addCaption(it, cmd.caption);
      return faded;
    },
    /** 插圖的狀態變了：記下來，items 裡正在顯示這張圖的換上去。 */
    setPicture(key: string, state: PictureState, items: Iterable<Item>): void {
      const prev = pictures.get(key);
      pictures.set(key, state);
      if (prev?.status === state.status && prev.src === state.src) return;
      for (const it of items) {
        if (isPicture(it.cmd) && pictureKey(it.cmd) === key) renderPicture(it, { fade: state.status === 'ready' });
      }
    },
  };
}
export type Figures = ReturnType<typeof createFigures>;
