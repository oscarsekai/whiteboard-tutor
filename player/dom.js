// 播放器各塊共用的小工具：建立元素、收選單、依時間推進的進度。不記任何狀態。

/** 建立一個元素：props 的 class、text、on 開頭的監聽另外處理，其他都當成屬性。 */
export const h = (tag, props = {}, ...children) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v);
  }
  el.append(...children);
  return el;
};

/** 在選單（含它的按鈕）以外的地方按下時收起選單。 */
export function closeOnOutside(menu, signal) {
  document.addEventListener('pointerdown', (e) => {
    if (!menu.contains(e.target)) menu.classList.remove('is-open');
  }, { signal });
}

/**
 * 依時間推進的進度（0→1），介面跟 Web Animation 一樣有 finished、pause、play、finish，
 * 可以跟其他動畫一起被暫停、跳過。onFrame(p) 每次推進都呼叫，p 到 1 時呼叫最後一次。
 */
export function ticker(duration, onFrame) {
  let elapsed = 0;
  let last = performance.now();
  let running = true;
  let done = false;
  let resolve;
  const finished = new Promise((r) => (resolve = r));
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
