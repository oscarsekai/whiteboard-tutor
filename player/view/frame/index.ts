// 互動圖的隔離框：放進頁面、收回報、照老師的 walk 操作、壞掉時通知。
import { FRAME_PATH, lastPosition, stateProblem, valuesProblem } from '../../../shared/board/interactive.ts';
import type { BoardCommand, Language } from '../../../shared/lesson.ts';
import { h, ticker, type Motion } from '../../dom.ts';
import { frameDocument, frameFonts } from './document.ts';

export type Values = Record<string, unknown>;
/** 互動圖的一次合格的回報。 */
export interface Report { values: Values; state: string }
/** 隔離框裡的滾動或捏合；x、y 是框裡的座標。 */
export interface FrameWheel { dx: number; dy: number; zoom: boolean; x: number; y: number }
/** 隔離框送來的一則訊息，每則只有其中一種。 */
interface Message {
  left?: boolean; error?: boolean; touch?: boolean; wheel?: FrameWheel; report?: { values: unknown; state: unknown };
}

const FRAME_WAIT_MS = 3000;

const widgets = new Map<unknown, (m: Message) => void>(); // 識別碼 → 收訊息的函式
window.addEventListener('message', (e) => widgets.get(e.data?.wbFrame)?.(e.data));

export interface WidgetHooks {
  /** 課程的語言。 */
  language: Language;
  /** 複習包這一頁的 nonce，白板頁沒有。 */
  nonce?: string;
  /** 收到合格的回報。 */
  onReport(): void;
  /** 學習者在圖裡按下或按鍵。 */
  onTouch(): void;
  /** 滾動或捏合要交給白板。 */
  onWheel(e: FrameWheel): void;
  /** 互動圖不能用了，換成靜態圖。只呼叫一次，之後的訊息都不理會。 */
  onFail(): void;
}

/**
 * 建立一張互動圖。frame 要立刻放進頁面，3 秒從這時起算。
 * 白板頁的內容放在 server 給的 /frame 裡，它有自己的內容限制；複習包沒有 server，改用 srcdoc，沿用整頁的限制。
 */
export function createWidget(cmd: BoardCommand, hooks: WidgetHooks) {
  const token = `w-${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
  const frame = h('iframe', { class: 'wb-widget-frame', sandbox: 'allow-scripts', title: String(cmd.caption ?? '') });
  const html = String(cmd.html ?? '');
  const content = frameDocument({ html, token, language: hooks.language });
  // 內容之外還會先載入幾次：白板頁先載入空的 /frame，再把內容寫上去
  const shells = hooks.nonce ? 0 : 1;
  if (hooks.nonce) frame.srcdoc = content.join(hooks.nonce);
  else frame.src = FRAME_PATH;
  frame.style.height = `${cmd.height}px`;
  const goal = lastPosition(cmd.walk);
  let current: Report | null = null; // 最後一次合格的回報
  let touched = false;
  let finished = false; // 老師的操作已經跳到最後位置，後面各步不再動
  let resolveReady = (): void => {};
  const ready = new Promise<void>((r) => { resolveReady = r; });
  const post = (set: Values): void => {
    if (Object.keys(set).length) frame.contentWindow?.postMessage({ wbFrame: token, set }, '*');
  };
  function dispose(): void {
    clearTimeout(timer);
    widgets.delete(token);
    resolveReady();
  }
  function fail(): void {
    if (!widgets.has(token)) return;
    dispose();
    hooks.onFail();
  }
  const timer = setTimeout(fail, FRAME_WAIT_MS);
  // 內容載入之後又載入一次，就是跳到別的網頁了；還沒載入完就跳走時少載入一次，靠 left 知道
  let loads = 0;
  frame.addEventListener('load', () => {
    loads += 1;
    if (loads <= shells) frame.contentWindow?.postMessage({ wbOpen: content }, '*');
    else if (loads > shells + 1) fail();
  });
  // 字型拿不到時就用系統字型，不影響操作
  ready.then(() => (widgets.has(token) ? frameFonts(html) : '')).then(
    (fonts) => { if (fonts) frame.contentWindow?.postMessage({ wbFrame: token, fonts }, '*'); },
    (e) => console.warn('互動圖改用系統字型', e),
  );
  function received(report: Report): void {
    const first = !current;
    current = report;
    if (first) {
      clearTimeout(timer);
      if (finished && !touched) post(goal);
      resolveReady();
    }
    hooks.onReport();
  }
  widgets.set(token, (m) => {
    if (m.left || (m.error && !current)) return fail();
    if (m.touch) {
      touched = true;
      hooks.onTouch();
    } else if (m.wheel) hooks.onWheel(m.wheel);
    else if (m.report) {
      const { values, state } = m.report;
      if (!valuesProblem(values) && !stateProblem(state)) received({ values: Object(values), state: String(state).trim() });
    }
  });

  /** 學習者沒碰過時，直接設到老師的最後位置；還沒回報過就等第一次回報再設。 */
  function finish(): void {
    if (finished) return;
    finished = true;
    if (current && !touched) post(goal);
  }
  /** 把一段等待或操作包成動畫：自己做完就沒事，被跳過時（finish）直接到最後位置。 */
  const skippable = (inner: Motion): Motion => {
    let over = false;
    void inner.finished.then(() => (over = true));
    return { ...inner, finish() {
      if (over) return;
      inner.finish();
      finish();
    } };
  };
  return {
    frame,
    dispose,
    finish,
    current: (): Report | null => current,
    /** 老師停止操作，數值留在現在的位置。 */
    touch(): void { touched = true; },
    /** 等到有第一次合格的回報，或換成靜態圖。 */
    untilReady(): Motion {
      let skip = (): void => {};
      const skipped = new Promise<void>((r) => { skip = r; });
      return skippable({ finished: Promise.race([ready, skipped]), pause() {}, play() {}, finish: skip });
    },
    /** 老師操作一步：兩邊都是數字的平滑移過去，其他的直接設定。 */
    operate(set: Values, ms: number): Motion {
      const from = current?.values ?? {};
      const moving = Object.entries(set).flatMap(([key, to]) => {
        const start = from[key];
        return typeof to === 'number' && typeof start === 'number' ? [{ key, start, to }] : [];
      });
      const direct = Object.fromEntries(Object.entries(set).filter(([k]) => !moving.some((m) => m.key === k)));
      return skippable(ticker(ms, (p) => {
        if (touched || finished || !widgets.has(token)) return;
        if (p === 0) return post(direct);
        const eased = p < 0.5 ? 2 * p * p : 1 - 2 * (1 - p) ** 2;
        post(Object.fromEntries(moving.map(({ key, start, to }) => [key, p >= 1 ? to : start + (to - start) * eased])));
      }));
    },
  };
}
export type Widget = ReturnType<typeof createWidget>;
