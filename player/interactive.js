// 互動圖的隔離框：放進頁面、收回報、照老師的 walk 操作、壞掉時通知。
import { FRAME_PATH, lastPosition, stateProblem, valuesProblem } from '../lib/shared/interactive.mjs';
import { rangeCovers } from '../lib/shared/font-range.mjs';
import { h, ticker } from './dom.js';

const FRAME_WAIT_MS = 3000;
const FRAME_CSS = `:root{--paper:#fbf8f0;--paper-deep:#f4eee0;--line:#e3dac6;--ink:#2a3140;--ink-soft:#34425f;--graphite:#6b7280;--red:#b4472a;--blue:#2563a8;--green:#3b7d4f;--yellow:#f8cf5b;
--hand:'Iansui','PingFang TC','Noto Sans TC','Microsoft JhengHei',sans-serif}
*{box-sizing:border-box}
html{overflow-x:hidden}
body{margin:0;padding:14px 18px;font:20px/1.4 var(--hand);color:var(--ink);background:#fff;-webkit-user-select:none;user-select:none}
input[type=range]{width:100%;height:30px;margin:2px 0;accent-color:var(--blue);cursor:pointer}
input[type=checkbox],input[type=radio]{width:20px;height:20px;accent-color:var(--blue)}
button,select{font:inherit;color:inherit;border:2px solid var(--ink);border-radius:12px;background:#fff;padding:3px 14px;cursor:pointer}
button:hover{background:var(--paper-deep)}
button:disabled{opacity:.45;cursor:default}
small{font-size:16px;color:var(--graphite)}`;

/** 在隔離框裡執行（用原始碼嵌進去，不能用到外面的變數）：提供 board，把回報、錯誤、滾動、碰過、離開告訴白板頁。 */
function frameRuntime(token, nonce, html, keepNonce) {
  'use strict';
  document.currentScript.remove();
  // 多數瀏覽器的內容限制管不到 WebRTC，拿掉它；框裡再開的框會有新的一份，但沒有 nonce 就不能執行程式
  for (const name of ['RTCPeerConnection', 'webkitRTCPeerConnection']) delete window[name];
  const insert = keepNonce(nonce);
  const send = (message) => {
    try {
      parent.postMessage({ wbFrame: token, ...message }, '*');
    } catch (e) {
      // 傳不出去的回報（例如數值裡有函式）是不合格的回報，當成沒發生
      if (e.name !== 'DataCloneError') throw e;
    }
  };
  let apply = null;
  let early = null; // onSet 還沒登記時收到的數值
  let touched = false;
  window.board = {
    onSet(fn) {
      apply = fn;
      if (early) fn(early);
      early = null;
    },
    report(values, state) { send({ report: { values, state } }); },
  };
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
  const touch = (e) => {
    if (!e.isTrusted) return;
    touched = true;
    send({ touch: true });
  };
  addEventListener('pointerdown', touch, true);
  addEventListener('keydown', touch, true);
  /** 滑鼠底下有內容比框高、還沒捲到頭的，就捲它。 */
  const scrollInside = (target, dy) => {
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
}

/**
 * 在隔離框裡、老師的程式之前執行：保管 nonce，只讓這個框裡的程式帶著它執行，回傳把老師的內容放進頁面的函式。
 * 老師的程式讀不到 nonce，所以它另外開的框什麼都執行不了。老師的程式會改寫內建函式，碰到 nonce 的地方都用先存好的原版。
 * 內容限制擋下的 onclick 這種寫在標籤上的程式，由這裡補上，讓互動圖照常能操作。
 */
function keepNonce(nonce) {
  'use strict';
  const { apply } = Reflect;
  const createElement = Document.prototype.createElement;
  const stopEvent = Event.prototype.stopImmediatePropagation;
  const setNonce = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'nonce').set;
  // 讀得到 nonce 的地方：元素的 nonce、違反限制的事件與報告（裡面有整份限制）
  for (const type of [window.HTMLElement, window.SVGElement, window.MathMLElement]) if (type) delete type.prototype.nonce;
  delete window.ReportingObserver;
  addEventListener('securitypolicyviolation', (e) => apply(stopEvent, e, []), true);

  const run = (code) => {
    const script = apply(createElement, document, ['script']);
    apply(setNonce, script, [nonce]);
    script.textContent = code;
    document.head.append(script);
    script.remove();
  };
  const bound = new WeakMap(); // 元素 → 已經補上的 {屬性: 內容}
  const bind = (el) => {
    for (const { name, value } of [...el.attributes]) {
      if (!name.startsWith('on') || !(name in el)) continue;
      const done = bound.get(el) ?? {};
      // 補過了，或老師的程式已經指定別的：不蓋掉
      if (done[name] === value || (!(name in done) && el[name])) continue;
      bound.set(el, { ...done, [name]: value });
      el[name] = null; // 寫錯而跑不起來時，不留下前一個
      window.wbBind = (fn) => { el[name] = fn; };
      run(`wbBind(function (event) { with (document) with (this) {\n${value}\n} })`);
      delete window.wbBind;
    }
  };
  const bindAll = (root) => {
    for (const el of root.querySelectorAll('*')) {
      bind(el);
      if (el.shadowRoot) watch(el.shadowRoot);
    }
  };
  const handle = (changes) => {
    for (const c of changes) {
      if (c.type === 'attributes') {
        if (c.attributeName.startsWith('on')) bind(c.target);
      } else for (const n of c.addedNodes) if (n instanceof Element) {
        bind(n);
        if (n.shadowRoot) watch(n.shadowRoot);
        bindAll(n);
      }
    }
  };
  const observer = new MutationObserver(handle);
  const watched = new WeakSet();
  function watch(root) {
    if (watched.has(root)) return;
    watched.add(root);
    observer.observe(root, { childList: true, subtree: true, attributes: true });
    bindAll(root);
  }
  watch(document);
  /** 改寫一個內建函式；原版的錯誤照樣丟出。 */
  const wrap = (owner, name, make) => { owner[name] = make(owner[name]); };
  // 剛加進來就觸發的，先補上再觸發
  const flushFirst = (original) => function (...args) {
    handle(observer.takeRecords());
    // 還沒放進頁面的元素觀察不到
    if (this instanceof Element && !this.isConnected) for (let el = this; el; el = el.parentElement) bind(el);
    return apply(original, this, args);
  };
  wrap(HTMLElement.prototype, 'click', flushFirst);
  wrap(EventTarget.prototype, 'dispatchEvent', flushFirst);
  wrap(Element.prototype, 'attachShadow', (original) => function (...args) {
    const root = apply(original, this, args);
    watch(root);
    return root;
  });
  wrap(Document.prototype, 'createElement', (original) => function (...args) {
    const el = apply(original, this, args);
    if (el instanceof HTMLScriptElement) apply(setNonce, el, [nonce]);
    return el;
  });

  const insert = (html) => {
    const range = document.createRange();
    range.selectNodeContents(document.body);
    const content = range.createContextualFragment(html);
    for (const script of content.querySelectorAll('script')) if (script instanceof HTMLScriptElement) apply(setNonce, script, [nonce]);
    bindAll(content);
    document.body.append(content); // 裡面的程式這時照順序執行
  };
  // 原版會清空頁面，連上面擋事件的監聽也清掉，nonce 就讀得到了；改成只接在後面
  const write = (...parts) => insert(parts.join(''));
  Object.assign(Document.prototype, { open: () => document, close() {}, write, writeln: write });
  return insert;
}

/** 隔離框裡的整份網頁，切成幾段，中間要接上 nonce：白板頁由 /frame 接上它自己的，複習包接上這一頁的。 */
const frameDocument = (html, token, language) => [
  `<!DOCTYPE html><html lang="${language}"><head><meta charset="utf-8"><style>${FRAME_CSS}</style></head><body><script nonce="`,
  `">(${frameRuntime})(${JSON.stringify(token)}, "`,
  `", ${JSON.stringify(html).replace(/</g, '\\u003c')}, ${keepNonce})</script></body></html>`,
];

const readAsData = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.addEventListener('load', () => resolve(reader.result));
  reader.addEventListener('error', () => reject(reader.error));
  reader.readAsDataURL(blob);
});

/** 隔離框連不了外，手寫字型由外層讀好交給它：只挑 text 用得到的那幾個檔，回傳一段 CSS。 */
async function frameFonts(text) {
  const used = [...new Set(text)].join('');
  const faces = [...document.styleSheets].flatMap((sheet) => [...sheet.cssRules].map((rule) => ({ rule, base: sheet.href ?? document.baseURI })))
    .filter(({ rule }) => rule instanceof CSSFontFaceRule && /Iansui/.test(rule.style.getPropertyValue('font-family')) && rangeCovers(rule.style.getPropertyValue('unicode-range'), used));
  const css = await Promise.all(faces.map(async ({ rule, base }) => {
    const get = (name) => rule.style.getPropertyValue(name);
    let [, url] = /url\(["']?([^"')]+)/.exec(get('src'));
    if (!url.startsWith('data:')) {
      const res = await fetch(new URL(url, base));
      if (!res.ok) throw new Error(`拿不到字型 ${url}：${res.status}`);
      url = await readAsData(await res.blob());
    }
    const range = get('unicode-range');
    return `@font-face{font-family:${get('font-family')};font-weight:${get('font-weight') || 400};font-display:swap;src:url(${url}) format("woff2")${range ? `;unicode-range:${range}` : ''}}`;
  }));
  return css.join('\n');
}

const widgets = new Map(); // 識別碼 → 收訊息的函式
window.addEventListener('message', (e) => widgets.get(e.data?.wbFrame)?.(e.data));

/**
 * 建立一張互動圖。frame 要立刻放進頁面，3 秒從這時起算。
 * 白板頁的內容放在 server 給的 /frame 裡，它有自己的內容限制；複習包沒有 server，改用 srcdoc，沿用整頁的限制。hooks：
 * - language：課程的語言
 * - nonce：複習包這一頁的 nonce，白板頁沒有
 * - onReport()：收到合格的回報
 * - onTouch()：學習者在圖裡按下或按鍵
 * - onWheel({dx, dy, zoom, x, y})：滾動或捏合要交給白板；x、y 是隔離框裡的座標
 * - onFail()：互動圖不能用了，換成靜態圖。只呼叫一次，之後的訊息都不理會
 */
export function createWidget(cmd, hooks) {
  const token = `w-${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
  const frame = h('iframe', { class: 'wb-widget-frame', sandbox: 'allow-scripts', title: String(cmd.caption ?? '') });
  const html = String(cmd.html ?? '');
  const content = frameDocument(html, token, hooks.language);
  // 內容之外還會先載入幾次：白板頁先載入空的 /frame，再把內容寫上去
  const shells = hooks.nonce ? 0 : 1;
  if (hooks.nonce) frame.srcdoc = content.join(hooks.nonce);
  else frame.src = FRAME_PATH;
  frame.style.height = `${cmd.height}px`;
  const goal = lastPosition(cmd.walk);
  let current = null; // 最後一次合格的回報 {values, state}
  let touched = false;
  let finished = false; // 老師的操作已經跳到最後位置，後面各步不再動
  let resolveReady;
  const ready = new Promise((r) => (resolveReady = r));
  const post = (set) => {
    if (Object.keys(set).length) frame.contentWindow?.postMessage({ wbFrame: token, set }, '*');
  };
  function dispose() {
    clearTimeout(timer);
    widgets.delete(token);
    resolveReady();
  }
  function fail() {
    if (!widgets.has(token)) return;
    dispose();
    hooks.onFail();
  }
  const timer = setTimeout(fail, FRAME_WAIT_MS);
  // 內容載入之後又載入一次，就是跳到別的網頁了；還沒載入完就跳走時少載入一次，靠 left 知道
  let loads = 0;
  frame.addEventListener('load', () => {
    loads += 1;
    if (loads <= shells) frame.contentWindow.postMessage({ wbOpen: content }, '*');
    else if (loads > shells + 1) fail();
  });
  // 字型拿不到時就用系統字型，不影響操作
  ready.then(() => widgets.has(token) && frameFonts(html)).then((fonts) => fonts && frame.contentWindow?.postMessage({ wbFrame: token, fonts }, '*'), (e) => console.warn('互動圖改用系統字型', e));
  widgets.set(token, (m) => {
    if (m.left || (m.error && !current)) return fail();
    if (m.touch) {
      touched = true;
      hooks.onTouch();
    } else if (m.wheel) hooks.onWheel(m.wheel);
    else if (m.report && !valuesProblem(m.report.values) && !stateProblem(m.report.state)) {
      const first = !current;
      current = { values: m.report.values, state: m.report.state.trim() };
      if (first) {
        clearTimeout(timer);
        if (finished && !touched) post(goal);
        resolveReady();
      }
      hooks.onReport();
    }
  });

  /** 學習者沒碰過時，直接設到老師的最後位置；還沒回報過就等第一次回報再設。 */
  function finish() {
    if (finished) return;
    finished = true;
    if (current && !touched) post(goal);
  }
  /** 把一段等待或操作包成動畫：自己做完就沒事，被跳過時（finish）直接到最後位置。 */
  const skippable = (inner) => {
    let over = false;
    inner.finished.then(() => (over = true));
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
    current: () => current,
    /** 老師停止操作，數值留在現在的位置。 */
    touch() { touched = true; },
    /** 等到有第一次合格的回報，或換成靜態圖。 */
    untilReady() {
      let skip;
      const skipped = new Promise((r) => (skip = r));
      return skippable({ finished: Promise.race([ready, skipped]), pause() {}, play() {}, finish: skip });
    },
    /** 老師操作一步：兩邊都是數字的平滑移過去，其他的直接設定。 */
    operate(set, ms) {
      const from = current?.values ?? {};
      const moving = Object.keys(set).filter((k) => typeof set[k] === 'number' && typeof from[k] === 'number');
      const direct = Object.fromEntries(Object.entries(set).filter(([k]) => !moving.includes(k)));
      return skippable(ticker(ms, (p) => {
        if (touched || finished || !widgets.has(token)) return;
        if (p === 0) return post(direct);
        const eased = p < 0.5 ? 2 * p * p : 1 - 2 * (1 - p) ** 2;
        post(Object.fromEntries(moving.map((k) => [k, p >= 1 ? set[k] : from[k] + (set[k] - from[k]) * eased])));
      }));
    },
  };
}
