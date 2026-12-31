// 空白鍵與右方向鍵：下一步。別的地方正在用這些鍵時不搶。

export interface KeysOptions {
  /** 播放器的容器；外面的對話框自己處理按鍵。 */
  root: HTMLElement;
  /** 放進播放器、但不歸它管的元素。 */
  foreign: (HTMLElement | undefined)[];
  signal: AbortSignal;
  onStep(): void;
}
export function listenKeys({ root, foreign, signal, onStep }: KeysOptions): void {
  // 不用 :focus-visible 判斷：滑鼠點過按鈕之後一按鍵，瀏覽器就把它算成鍵盤的焦點
  let tabbed = false;
  /** 這個鍵是不是歸按下時所在的元素。 */
  const takes = (at: Element, key: string): boolean => {
    if (at instanceof HTMLInputElement || at instanceof HTMLTextAreaElement) return true;
    if (at instanceof HTMLElement && at.isContentEditable) return true;
    // 用 Tab 走到按鈕上時，空白鍵是按那個按鈕；滑鼠點過的按鈕不算，空白鍵照樣是跳過
    if (key === ' ' && tabbed && at.matches('button, a')) return true;
    return at !== document.body && (!root.contains(at) || foreign.some((el) => el?.contains(at)));
  };
  window.addEventListener('pointerdown', () => { tabbed = false; }, { signal, capture: true });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') tabbed = true;
    if (e.key !== ' ' && e.key !== 'ArrowRight') return;
    if (e.target instanceof Element && takes(e.target, e.key)) return;
    e.preventDefault();
    onStep();
  }, { signal });
}
