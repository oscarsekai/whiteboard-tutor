// 教案的浮層。
import { h } from '../dom.ts';
import type { FrameWords, LessonWords } from '../texts.ts';

export interface BlueprintOptions {
  words: LessonWords; frame: FrameWords;
  signal: AbortSignal;
  /** 教案的文字；還沒寫好是 null，拿不到時 reject。 */
  load(): Promise<string | null>;
  /** 要在狀態列提示一下。 */
  onFlash(text: string, ms: number): void;
  /** 「教案」收在「⋯」裡、選單已經收起時，關掉浮層後焦點放哪裡。 */
  fallback(): HTMLElement;
}
export function createBlueprint({ words, frame, signal, load, onFlash, fallback }: BlueprintOptions) {
  const button = h('button', { class: 'wb-btn wb-blueprint-btn', text: words.plan, onclick: () => void open() });
  const text = h('pre');
  const closeBtn = h('button', { class: 'wb-btn wb-panel-close', text: words.close, onclick: () => close() });
  const panel = h('div', { class: 'wb-panel', role: 'dialog', 'aria-label': words.plan }, closeBtn, text);
  async function open(): Promise<void> {
    let plan: string | null;
    try {
      plan = await load();
    } catch {
      // server 停了或出錯：不開浮層，用介面固定文字裡最接近的提示請學習者再按一次
      return onFlash(frame.failed, 3000);
    }
    text.textContent = plan ?? words.planMissing;
    panel.classList.add('is-open');
    closeBtn.focus();
  }
  function close(): void {
    panel.classList.remove('is-open');
    (button.checkVisibility() ? button : fallback()).focus();
  }
  // 上面蓋著對話框時，Esc 是收那一個
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && panel.classList.contains('is-open') && !document.querySelector('dialog[open]')) close();
  }, { signal });
  return { button, panel };
}
