// 點段落發問：滑過板書或圖就框起來、在它上方出現選單，移開收起；點一下釘住，點空白處才收。
import type { Target } from '../../shared/lesson.ts';
import { h } from '../dom.ts';
import type { LessonWords } from '../texts.ts';
import type { View } from './index.ts';

export interface AskOptions {
  words: LessonWords;
  /** 中止時自己停掉計時。 */
  signal: AbortSignal;
  /** 現在能不能發問；複習包與下課後不能。 */
  enabled(): boolean;
  /** 白板區的可視範圍。 */
  area: View['area'];
  /** 那一塊是什麼。 */
  targetOf(el: HTMLElement): Target | null;
  /** 選了問法。 */
  onAsk(target: Target, text: string): void;
}

/** 建立點段落發問的選單。 */
export function createAsk({ words, signal, enabled, area, targetOf, onAsk }: AskOptions) {
  const bubble = h('div', { class: 'wb-bubble' }, h('span', { class: 'wb-bubble-label', text: words.ask }));
  let target: Target | null = null;
  let framed: HTMLElement | null = null; // 框起來的那一塊
  let pinned = false;
  let closeTimer: ReturnType<typeof setTimeout> | null = null;
  for (const text of words.itemAsks) {
    bubble.append(h('button', { text, onclick: () => {
      const asked = target;
      close();
      if (asked) onAsk(asked, text);
    } }));
  }
  const keep = (): void => {
    if (closeTimer !== null) clearTimeout(closeTimer);
    closeTimer = null;
  };
  // 從離開那一刻起算，之後滑鼠繼續動不重新計時
  const closeSoon = (): void => {
    if (closeTimer !== null || pinned) return;
    closeTimer = setTimeout(() => {
      closeTimer = null;
      if (!pinned) close();
    }, 250);
  };
  /** 這個位置是哪一塊可以提問的板書或圖；互動圖有自己的「問老師」，不出現這個選單。 */
  const askable = (at: EventTarget | null): HTMLElement | null => {
    const el = enabled() && at instanceof Element ? at.closest<HTMLElement>('.wb-item') : null;
    return el && !el.classList.contains('is-interactive') ? el : null;
  };
  function open(el: HTMLElement, pin: boolean): void {
    keep();
    if (framed !== el) {
      const asked = targetOf(el);
      close();
      if (!asked) return;
      target = asked;
      framed = el;
      el.classList.add('is-ask-target');
    }
    pinned = pinned || pin;
    bubble.classList.add('is-open');
    move();
  }
  bubble.addEventListener('pointerenter', keep);
  bubble.addEventListener('pointerleave', closeSoon);
  signal.addEventListener('abort', keep);

  // ---- 對外的功能 ----
  /** 滑到 at 這個位置：是可以提問的一塊就框起來，不是（或移出白板區，at 是 null）就過一下收起；釘住的不換。 */
  function hover(at: EventTarget | null): void {
    if (pinned) return;
    const el = askable(at);
    if (el) open(el, false);
    else if (framed) closeSoon();
  }
  /** 點了 at 這個位置：是可以提問的一塊就打開並釘住，不是就收起。 */
  function tap(at: EventTarget | null): void {
    const el = askable(at);
    if (el) open(el, true);
    else close();
  }
  /** 收起選單，拿掉框。 */
  function close(): void {
    keep();
    bubble.classList.remove('is-open');
    framed?.classList.remove('is-ask-target');
    framed = null;
    target = null;
    pinned = false;
  }
  /**
   * 選單跟著框起來的那一塊走：左緣對齊那一塊（含虛線框外擴的 6px），底部在框上方 8px；上方被頂部控制列擋住時改放到下方，
   * 下方也放不下（那一塊比可視區還高）時貼在可視區上緣。那一塊已經不在或變成互動圖時收起。
   */
  function move(): void {
    if (!framed) return;
    if (!framed.isConnected || framed.classList.contains('is-interactive')) return close();
    const r = framed.getBoundingClientRect();
    const seen = area();
    const height = bubble.offsetHeight;
    let top = r.top - 6 - 8 - height;
    if (top < seen.top) top = r.bottom + 6 + 8;
    if (top + height > seen.bottom) top = seen.top;
    // fixed 的位置是從 stage 左緣算的
    bubble.style.left = `${Math.max(8, Math.min(r.left - seen.left - 6, seen.width - bubble.offsetWidth - 8))}px`;
    bubble.style.top = `${top}px`;
  }

  return { el: bubble, hover, tap, close, move };
}
