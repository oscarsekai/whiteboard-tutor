// 隔離框裡，保管這一頁的 nonce。跟 runtime.ts 一起單獨打包，不能引用框外的東西。

type Listener = (event: Event) => unknown;

/**
 * 要在老師的程式之前執行：保管 nonce，只讓這個框裡的程式帶著它執行，回傳把老師的內容放進頁面的函式。
 * 老師的程式讀不到 nonce，所以它另外開的框什麼都執行不了。老師的程式會改寫內建函式，碰到 nonce 的地方都用先存好的原版。
 * 內容限制擋下的 onclick 這種寫在標籤上的程式，由這裡補上，讓互動圖照常能操作。
 */
export function keepNonce(nonce: string): (html: string) => void {
  const { apply } = Reflect;
  const createElement = Document.prototype.createElement;
  const stopEvent = Event.prototype.stopImmediatePropagation;
  const setNonce = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'nonce')?.set;
  if (!setNonce) throw new Error('nonce');
  // 讀得到 nonce 的地方：元素的 nonce、違反限制的事件與報告（裡面有整份限制）
  for (const type of [window.HTMLElement, window.SVGElement, window.MathMLElement]) {
    if (type) Reflect.deleteProperty(type.prototype, 'nonce');
  }
  Reflect.deleteProperty(window, 'ReportingObserver');
  addEventListener('securitypolicyviolation', (e) => apply(stopEvent, e, []), true);

  const run = (code: string): void => {
    const script = apply(createElement, document, ['script']) as HTMLScriptElement;
    apply(setNonce, script, [nonce]);
    script.textContent = code;
    document.head.append(script);
    script.remove();
  };
  const shared = window as unknown as { wbBind?: (fn: Listener) => void };
  const bound = new WeakMap<Element, Record<string, string>>(); // 元素 → 已經補上的 {屬性: 內容}
  const bind = (el: Element): void => {
    const handlers = el as unknown as Record<string, Listener | null>;
    for (const { name, value } of [...el.attributes]) {
      if (!name.startsWith('on') || !(name in el)) continue;
      const done = bound.get(el) ?? {};
      // 補過了，或老師的程式已經指定別的：不蓋掉
      if (done[name] === value || (!(name in done) && handlers[name])) continue;
      bound.set(el, { ...done, [name]: value });
      handlers[name] = null; // 寫錯而跑不起來時，不留下前一個
      shared.wbBind = (fn) => { handlers[name] = fn; };
      run(`wbBind(function (event) { with (document) with (this) {\n${value}\n} })`);
      delete shared.wbBind;
    }
  };
  const bindAll = (root: ParentNode): void => {
    for (const el of root.querySelectorAll('*')) {
      bind(el);
      if (el.shadowRoot) watch(el.shadowRoot);
    }
  };
  const handle = (changes: MutationRecord[]): void => {
    for (const { type, target, attributeName, addedNodes } of changes) {
      if (type === 'attributes') {
        if (attributeName?.startsWith('on')) bind(target as Element);
      } else for (const n of addedNodes) if (n instanceof Element) {
        bind(n);
        if (n.shadowRoot) watch(n.shadowRoot);
        bindAll(n);
      }
    }
  };
  const observer = new MutationObserver(handle);
  const watched = new WeakSet<Node>();
  function watch(root: Document | ShadowRoot): void {
    if (watched.has(root)) return;
    watched.add(root);
    observer.observe(root, { childList: true, subtree: true, attributes: true });
    bindAll(root);
  }
  watch(document);
  /** 改寫一個內建函式；原版的錯誤照樣丟出。 */
  const wrap = <O, K extends keyof O>(owner: O, name: K, make: (original: O[K]) => O[K]): void => { owner[name] = make(owner[name]); };
  // 剛加進來就觸發的，先補上再觸發
  const flushFirst = <T, A extends unknown[], R>(original: (this: T, ...args: A) => R) => function flushed(this: T, ...args: A): R {
    handle(observer.takeRecords());
    // 還沒放進頁面的元素觀察不到
    if (this instanceof Element && !this.isConnected) for (let el: Element | null = this; el; el = el.parentElement) bind(el);
    return apply(original, this, args);
  };
  wrap(HTMLElement.prototype, 'click', flushFirst);
  wrap(EventTarget.prototype, 'dispatchEvent', flushFirst);
  wrap(Element.prototype, 'attachShadow', (original) => function attach(this: Element, ...args) {
    const root = apply(original, this, args);
    watch(root);
    return root;
  });
  wrap(Document.prototype, 'createElement', (original) => function create(this: Document, ...args: [string]) {
    const el: HTMLElement = apply(original, this, args);
    if (el instanceof HTMLScriptElement) apply(setNonce, el, [nonce]);
    return el;
  } as typeof original);

  const insert = (html: string): void => {
    const range = document.createRange();
    range.selectNodeContents(document.body);
    const content = range.createContextualFragment(html);
    for (const script of content.querySelectorAll('script')) if (script instanceof HTMLScriptElement) apply(setNonce, script, [nonce]);
    bindAll(content);
    document.body.append(content); // 裡面的程式這時照順序執行
  };
  // 原版會清空頁面，連上面擋事件的監聽也清掉，nonce 就讀得到了；改成只接在後面
  const write = (...parts: string[]): void => insert(parts.join(''));
  Object.assign(Document.prototype, { open: () => document, close() {}, write, writeln: write });
  return insert;
}
