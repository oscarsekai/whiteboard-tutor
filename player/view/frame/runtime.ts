// 在隔離框裡執行的程式：提供 board，把回報、錯誤、滾動、碰過、離開告訴白板頁。
// 單獨打包成文字放進框裡（`?script`），看不到白板頁的任何東西；要的資料寫在自己這個 <script> 的 data-setup。
import { keepNonce } from './nonce.ts';

type Values = Record<string, unknown>;

const own = document.currentScript;
if (!(own instanceof HTMLScriptElement)) throw new Error('setup');
const { nonce } = own;
const { token, html }: { token: string; html: string } = JSON.parse(own.dataset.setup ?? '');
own.remove();
// 多數瀏覽器的內容限制管不到 WebRTC，拿掉它；框裡再開的框會有新的一份，但沒有 nonce 就不能執行程式
for (const name of ['RTCPeerConnection', 'webkitRTCPeerConnection']) Reflect.deleteProperty(window, name);
const insert = keepNonce(nonce);

const send = (message: object): void => {
  try {
    parent.postMessage({ wbFrame: token, ...message }, '*');
  } catch (e) {
    // 傳不出去的回報（例如數值裡有函式）是不合格的回報，當成沒發生
    if (!(e instanceof Error && e.name === 'DataCloneError')) throw e;
  }
};
let apply: ((set: Values) => void) | null = null;
let early: Values | null = null; // onSet 還沒登記時收到的數值
let touched = false;
Object.assign(window, { board: {
  onSet(fn: (set: Values) => void) {
    apply = fn;
    if (early) fn(early);
    early = null;
  },
  report(values: unknown, state: unknown) { send({ report: { values, state } }); },
} });
addEventListener('message', (e) => {
  if (e.source !== parent || e.data?.wbFrame !== token) return;
  // 識別碼不讓老師的程式看到：這裡最先登記，擋住後面的監聽
  e.stopImmediatePropagation();
  if (e.data.fonts) {
    const style = document.createElement('style');
    style.textContent = e.data.fonts;
    document.head.append(style);
    return;
  }
  // 學習者碰過之後，老師還在路上的操作也不算
  if (touched) return;
  if (apply) apply(e.data.set);
  else early = { ...early, ...e.data.set };
});
addEventListener('error', () => send({ error: true }));
addEventListener('unhandledrejection', () => send({ error: true }));
addEventListener('pagehide', () => send({ left: true }));
const touch = (e: Event): void => {
  if (!e.isTrusted) return;
  touched = true;
  send({ touch: true });
};
addEventListener('pointerdown', touch, true);
addEventListener('keydown', touch, true);
/** 滑鼠底下有內容比框高、還沒捲到頭的，就捲它。 */
const scrollInside = (target: EventTarget | null, dy: number): boolean => {
  for (let el = target instanceof Element ? target : null; el; el = el.parentElement) {
    const scrolls = el === document.scrollingElement || /auto|scroll/.test(getComputedStyle(el).overflowY);
    const room = dy > 0 ? el.scrollHeight - el.clientHeight - el.scrollTop : el.scrollTop;
    if (!scrolls || dy === 0 || room < 1) continue;
    el.scrollTop += dy;
    return true;
  }
  return false;
};
addEventListener('wheel', (e) => {
  e.preventDefault();
  const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? innerHeight : 1;
  const zoom = e.ctrlKey || e.metaKey;
  if (!zoom && scrollInside(e.target, e.deltaY * unit)) return;
  send({ wheel: { dx: e.deltaX * unit, dy: e.deltaY * unit, zoom, x: e.clientX, y: e.clientY } });
}, { passive: false, capture: true });
insert(html);
