// 播放器各塊共用的小工具：建立元素、收選單、依時間推進的進度。不記任何狀態。

type Props = Record<string, string | ((e: Event) => void)>;

/** 建立一個元素：props 的 class、text、on 開頭的監聽另外處理，其他都當成屬性。 */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K, props: Props = {}, ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (typeof v !== 'string') el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else el.setAttribute(k, v);
  }
  el.append(...children);
  return el;
}

/** 在選單（含它的按鈕）以外的地方按下時收起選單。 */
export function closeOnOutside(menu: HTMLElement, signal: AbortSignal): void {
  document.addEventListener('pointerdown', (e) => {
    if (!(e.target instanceof Node && menu.contains(e.target))) menu.classList.remove('is-open');
  }, { signal });
}

/** 一段進行中的動作，可以暫停、繼續、直接做完。瀏覽器的 Animation 也符合。 */
export interface Motion { finished: Promise<unknown>; pause(): void; play(): void; finish(): void }

/**
 * 依時間推進的進度（0→1），可以跟其他動畫一起被暫停、跳過。
 * onFrame(p) 每次推進都呼叫，p 到 1 時呼叫最後一次。
 */
export function ticker(duration: number, onFrame: (p: number) => void): Motion {
  let elapsed = 0;
  let last = performance.now();
  let running = true;
  let done = false;
  // 複習包會交給別人用各種瀏覽器打開：Promise.withResolvers、Map.groupBy 這類 2024 年才有的不用
  let resolve = (): void => {};
  const finished = new Promise<void>((r) => { resolve = r; });
  const end = () => {
    if (done) return;
    done = true;
    clearInterval(timer);
    onFrame(1);
    resolve();
  };
  const timer = setInterval(() => {
    const now = performance.now();
    if (running) elapsed += now - last;
    last = now;
    if (duration <= 0 || elapsed >= duration) end();
    else onFrame(elapsed / duration);
  }, 16);
  onFrame(0);
  return {
    finished,
    pause() { running = false; },
    play() { running = true; last = performance.now(); },
    finish: end,
  };
}
