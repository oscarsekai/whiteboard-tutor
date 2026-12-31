// 狀態列、等老師時回顯的那句與倒數。蓋過的順序：送出失敗這類短提示 ＞ 連線中斷 ＞ 一般提示。
import { h } from '../dom.ts';
import type { FrameWords, LessonWords } from '../texts.ts';

export interface StatusOptions {
  /** 在等老師：面板收起上一題的問句、換成會動的等待提示。 */
  waiting?: boolean;
  /** 只要會動的提示，剛講的那句留著（同一回合的後段還沒到）。 */
  busy?: boolean;
  /** 學習者剛送出的那句。 */
  said?: string;
  /** 估計還要幾秒，有給就倒數。 */
  seconds?: number;
}
interface StatusParts {
  /** 整個面板，等待的樣式掛在它上面。 */
  dock: HTMLElement;
  words: LessonWords; frame: FrameWords; signal: AbortSignal;
}
export function createStatus({ dock, words, frame, signal }: StatusParts) {
  const line = h('div', { class: 'wb-status' });
  const echo = h('div', { class: 'wb-echo' });
  const eta = h('div', { class: 'wb-eta' });
  const now = { text: '', waiting: false, busy: false, connLost: false, flash: '' };
  let etaTimer: ReturnType<typeof setInterval> | undefined;
  let flashTimer: ReturnType<typeof setTimeout> | undefined;
  function render(): void {
    line.textContent = now.flash || (now.connLost ? frame.lost : now.text);
    // 等待的樣式只配等待的文字；上一題的問句在等待時一直收著
    dock.classList.toggle('is-waiting', now.waiting);
    line.classList.toggle('is-busy', now.busy && !now.flash && !now.connLost);
  }
  function countDown(seconds: number): void {
    const until = Date.now() + seconds * 1000;
    const tick = (): void => {
      const left = Math.ceil((until - Date.now()) / 1000);
      eta.textContent = left > 0 ? words.seconds(left) : words.almost;
      if (left <= 0) clearInterval(etaTimer);
    };
    etaTimer = setInterval(tick, 250);
    tick();
  }
  signal.addEventListener('abort', () => {
    clearInterval(etaTimer);
    clearTimeout(flashTimer);
  });
  return {
    els: [echo, line, eta],
    /** 換一般提示。 */
    set(text: string, { waiting = false, busy = waiting, said = '', seconds = 0 }: StatusOptions = {}): void {
      Object.assign(now, { text, waiting, busy });
      echo.textContent = waiting ? said : '';
      clearInterval(etaTimer);
      eta.textContent = '';
      if (waiting && seconds > 0) countDown(seconds);
      render();
    },
    /** 連線斷了或恢復。 */
    setConnLost(lost: boolean): void {
      now.connLost = lost;
      render();
    },
    /** 提示 ms 毫秒，時間到自己換回來。 */
    flash(text: string, ms: number): void {
      now.flash = text;
      clearTimeout(flashTimer);
      flashTimer = setTimeout(() => {
        now.flash = '';
        render();
      }, ms);
      render();
    },
  };
}
