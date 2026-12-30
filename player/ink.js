// 內容：畫過的東西的登記表，以及板書、圖、標記、互動圖、插圖、占位怎麼畫上去、怎麼進場。
// 畫過什麼只有這裡能改。放在哪裡由白板區決定；誰先誰後、講解多長由播放順序決定。
import { isPicture, isQuestionNote, nonEmpty, pictureKey } from '../shared/rules.mjs';
import { letteredList, matchBoard, parseBoard, plainText } from '../shared/board/board.mjs';
import { graphProblems, graphSvg } from '../shared/board/plot/graph.mjs';
import { isInteractive, isPlaceholder } from '../shared/board/interactive.mjs';
import { h, ticker } from './dom.js';
import { DRAW, SVG_NS, drawUnits, handEllipse, hash, makePen, placePen, roughen, sanitizeSvg, topLayers, viewBoxWidth } from './pen.js';
import { createWidget } from './interactive.js';

const FIGURE_MAX_W = 480;
// 老師操作互動圖的一步，在這句講解的前六成時間內移到；留一點給訊息來回
const OPERATE_PART = 0.55;
const HL_COLORS = { yellow: 'wb-hl-yellow', green: 'wb-hl-green' };
const CIRCLE_COLORS = { blue: '#2563A8', red: '#B4472A' };

/**
 * 建立內容。view 是白板區；language 是課程的語言，words 是白板上的字；wcps 是板書每秒寫幾個字；pace() 回傳 {speed}；assets 是已知的插圖狀態；
 * isEnded() 是下課了沒；frameNonce 是複習包這一頁的 nonce。signal 中止時停掉互動圖。回呼：
 * - onWidget()：有一塊變成互動圖
 * - onWidgetTouch()、onWidgetEnter()：學習者在互動圖裡按下、滑鼠移進去（白板區收不到這些）
 * - onQuestion(question)：按了互動圖的「問老師」；question 是 {target(), current(), alive()}：
 *   那張圖的 {board, id, excerpt}、現在的 {values, state}、是不是還是那張互動圖
 * - onQuestionChange(question)：那張圖的數值變了，或不再是互動圖
 */
export function createInk({ language, words, view, live, signal, wcps, pace, assets: known, frameNonce, isEnded, onWidget, onWidgetTouch, onWidgetEnter, onQuestion, onQuestionChange }) {
  const items = new Map(); // 內容的 id → {el, cmd, root?, anns: [], widget, question}
  const dropped = []; // 下課時拿掉的占位；下課沒送成功時放回去
  /** 點到的是哪一塊：excerpt 是那塊的字或圖的說明，會交給老師，不能是空的。 */
  function targetOf(cmd) {
    const text = cmd.do === 'note' ? Array.from(plainText(cmd.html)).slice(0, 80).join('') : cmd.caption;
    return { board: cmd.board, id: cmd.id, excerpt: nonEmpty(text) ? text : cmd.do === 'note' ? words.thisNote : words.thisFigure };
  }

  // ---- 板書 ----
  function renderMath(span) {
    if (!window.katex) return;
    try {
      window.katex.render(span.dataset.tex, span, { throwOnError: false });
    } catch {
      // KaTeX 失敗時保留原始式子
    }
  }
  function buildBoard(node, parent) {
    for (const ch of node.children) {
      if (ch.pieces) {
        for (const p of ch.pieces) {
          if (p.kind === 'text') parent.append(document.createTextNode(p.s));
          else {
            const m = h('span', { class: 'wb-math', 'data-tex': p.tex, text: `$${p.tex}$` });
            renderMath(m);
            parent.append(m);
          }
        }
      } else {
        const el = document.createElement(ch.tag);
        if (ch.color) el.style.color = ch.color;
        if (letteredList(ch)) el.classList.add('wb-lettered'); // 選項自己有 A、B，不再加 1、2
        buildBoard(ch, el);
        parent.append(el);
      }
    }
  }

  /** 這條指令要畫在哪一塊：沒有就新放一塊到白板上，有就清空那一塊；都還沒有內容。 */
  function itemFor(cmd) {
    let it = items.get(cmd.id);
    if (!it) {
      const text = cmd.do === 'note';
      const el = text ? h('div', { class: 'wb-item wb-text' }) : h('figure', { class: 'wb-item wb-figure' });
      el.classList.toggle('is-question', isQuestionNote(cmd));
      el.dataset.id = cmd.id;
      // 只放過占位的白板下課時會整塊拿掉，標題還記在占位上
      const title = cmd.title ?? dropped.find((c) => c.board === cmd.board)?.title ?? cmd.board;
      view.put(el, { board: cmd.board, title, column: !text ? 'visual' : cmd.place === 'recap' ? 'notes' : 'main', turn: cmd.turn });
      it = { el, cmd, anns: [], widget: null, question: null };
      items.set(cmd.id, it);
    }
    clearWidget(it);
    // 同一個 id 在原位取代內容，原本的標記一起移除
    it.el.replaceChildren();
    it.anns = [];
    it.cmd = cmd;
    return it;
  }

  /** 這張圖不再是互動圖（換成靜態圖、被改寫）：不再收它的訊息，附著的也收掉。 */
  function clearWidget(it) {
    const { widget, question } = it;
    it.widget = null;
    it.question = null;
    it.el.classList.remove('is-interactive');
    if (!widget) return;
    onQuestionChange(question);
    widget.dispose();
  }
  const addCaption = (it, text) => {
    if (typeof text === 'string' && text) it.el.append(h('figcaption', { text }));
  };
  function putSvg(it, svg) {
    svg.style.width = `${Math.min(FIGURE_MAX_W, viewBoxWidth(svg))}px`;
    it.el.append(svg);
  }
  /** 放上結構圖，再換成手繪版；回傳換好的 Promise。沒有可用的 SVG 時回傳 null。 */
  function putDiagram(it, markup) {
    const svg = typeof markup === 'string' ? sanitizeSvg(markup) : null;
    if (!svg) return null;
    putSvg(it, svg);
    return roughen(svg, hash(`${it.cmd.id}:${it.cmd.turn}`)).then((out) => {
      if (!out || !svg.isConnected) return;
      out.style.width = svg.style.width;
      svg.replaceWith(out);
    });
  }

  // ---- 互動圖 ----
  function markInteractive(it) {
    it.el.classList.add('is-interactive');
    onWidget();
  }
  function renderPlaceholder(it) {
    markInteractive(it);
    it.el.append(h('div', { class: 'wb-widget-pending' }, h('div', { class: 'wb-drawing-badge', text: words.makingWidget })));
    addCaption(it, it.cmd.caption);
  }
  function renderInteractive(it) {
    const { cmd } = it;
    const askBtn = h('button', { class: 'wb-widget-ask', text: words.askTeacher, disabled: '', onclick: () => {
      widget.touch();
      onQuestion(question);
    } });
    const widget = createWidget(cmd, {
      language,
      nonce: frameNonce,
      onReport() {
        askBtn.disabled = false;
        onQuestionChange(question);
      },
      onTouch: onWidgetTouch,
      onWheel: (e) => view.wheel(e, widget.frame),
      onFail() {
        clearWidget(it);
        it.el.replaceChildren();
        putDiagram(it, cmd.svg);
        addCaption(it, words.widgetFailed(cmd.caption ?? ''));
      },
    });
    const question = { target: () => targetOf(cmd), current: widget.current, alive: () => it.widget === widget };
    widget.frame.addEventListener('pointerenter', onWidgetEnter);
    it.widget = widget;
    it.question = question;
    markInteractive(it);
    const card = h('div', { class: 'wb-widget' }, widget.frame);
    if (live) card.append(h('div', { class: 'wb-widget-foot' }, h('span', { text: words.widgetHint }), askBtn));
    it.el.append(card);
    addCaption(it, cmd.caption);
  }

  // ---- 進場動畫：都回傳跟 Web Animation 一樣介面的東西 ----
  const anim = (el, frames, duration, delay = 0, easing = 'cubic-bezier(.22,1,.36,1)') => () => el.animate(frames, { duration, delay, easing, fill: 'backwards' });

  /** 把元素裡某個點（畫面座標）換成元素自己的座標：鏡頭縮放時也對。 */
  function localPoint(el, x, y) {
    const base = el.getBoundingClientRect();
    const k = el.offsetWidth / (base.width || 1);
    return [(x - base.left) * k, (y - base.top) * k];
  }
  /** 筆尖跟著 point(p) 走；point 回傳元素座標，回傳 null 時先藏起來。畫完筆消失。 */
  function penFollow(el, duration, point) {
    const pen = makePen();
    el.append(pen);
    return ticker(duration, (p) => {
      if (p >= 1) return pen.remove();
      const at = point(p);
      pen.style.visibility = at ? '' : 'hidden';
      if (at) placePen(pen, ...at);
    });
  }

  /**
   * 用筆把幾個部分依序畫出來：parts 是 [{root, skip}]。
   * 照筆畫長度算時間，超過 maxMs 就等比例加快。做完（或被跳過）時圖還原成原本的樣子。
   */
  function drawByPen(el, parts, maxMs) {
    const groups = parts.map(({ root, skip = new Set() }) => ({ root, units: drawUnits(root, skip) }));
    const list = groups.flatMap(({ root, units }) => units.map((u) => ({ ...u, root })));
    const natural = list.reduce((sum, u) => sum + u.ms, 0);
    const total = Math.min(natural / pace().speed, maxMs);
    for (const g of groups) if (g.units.length) g.root.style.opacity = '0';
    const pen = makePen();
    pen.style.visibility = 'hidden';
    el.append(pen);
    let i = 0;
    let before = 0;
    return ticker(total, (p) => {
      const now = p * natural;
      while (i < list.length && (p >= 1 || before + list[i].ms <= now)) {
        list[i].root.style.opacity = '';
        before += list[i].ms;
        list[i++].done();
      }
      if (p >= 1) {
        for (const g of groups) g.root.style.opacity = '';
        pen.remove();
        return;
      }
      const u = list[i];
      if (!u) return;
      u.root.style.opacity = '';
      const at = u.at((now - before) / u.ms);
      pen.style.visibility = at ? 'visible' : 'hidden';
      if (!at) return;
      const m = at[2].getScreenCTM();
      if (m) placePen(pen, ...localPoint(el, m.a * at[0] + m.c * at[1] + m.e, m.b * at[0] + m.d * at[1] + m.f));
    });
  }

  /**
   * 板書逐字寫出：照閱讀順序一個字一個字出現，KaTeX 數學式與 code 片段整段一起出現；
   * 字尾跟著白板筆。寫完拿掉逐字的包裝，螢光筆與圈選照原本的文字節點比對。
   */
  function typewriter(el, board) {
    // 一個 unit 是一次出現的東西：一個字（連同它前面的空白）、一整段數學式或 code
    const units = [];
    let blanks = []; // 還沒跟著字出現的空白
    const walk = (node) => {
      for (const ch of [...node.childNodes]) {
        if (ch.nodeType === 3) {
          const frag = document.createDocumentFragment();
          for (const c of Array.from(ch.data)) {
            const span = h('span', { class: 'wb-ch wb-unrev', text: c });
            frag.append(span);
            if (!/\S/.test(c)) blanks.push(span);
            else {
              units.push([...blanks, span]);
              blanks = [];
            }
          }
          ch.replaceWith(frag);
        } else if (ch.nodeType === 1) {
          if (ch.classList.contains('wb-math') || ch.localName === 'code' || ch.localName === 'pre') {
            ch.classList.add('wb-unrev');
            units.push([...blanks, ch]);
            blanks = [];
          } else walk(ch);
        }
      }
    };
    walk(board);
    // 清單項目的圓點、編號等那一項寫出第一個字才出現
    for (const li of board.querySelectorAll('li')) li.classList.add('wb-li-unrev');
    const pen = makePen();
    el.append(pen);
    let shown = 0;
    const show = (u) => {
      for (const n of u) n.classList.remove('wb-unrev');
      // 前面帶的空白可能還在上一項裡，看這格真正的字落在哪一項（連同外層清單的項目）
      for (let li = u.at(-1).closest('li'); li && board.contains(li); li = li.parentElement.closest('li')) li.classList.remove('wb-li-unrev');
    };
    const finish = () => {
      for (const u of board.querySelectorAll('.wb-unrev')) u.classList.remove('wb-unrev');
      for (const li of board.querySelectorAll('.wb-li-unrev')) li.classList.remove('wb-li-unrev');
      for (const s of board.querySelectorAll('.wb-ch')) s.replaceWith(s.textContent);
      board.normalize();
      pen.remove();
    };
    const duration = (units.length / (wcps * pace().speed)) * 1000;
    return ticker(duration, (p) => {
      if (p >= 1) return finish();
      const n = Math.min(units.length, Math.floor(p * units.length) + 1);
      while (shown < n) show(units[shown++]);
      const last = units[shown - 1]?.at(-1);
      const r = last && [...last.getClientRects()].at(-1);
      if (!r) return;
      placePen(pen, ...localPoint(el, r.right, r.bottom));
    });
  }

  // ---- 插圖：狀態 pending／ready／failed，src 由外掛給（server 網址或內嵌的 data URI）----
  const assets = new Map(Object.entries(known ?? {}));
  function renderIllustration(it, { fade = false } = {}) {
    const cmd = it.cmd;
    const a = assets.get(pictureKey(cmd));
    it.el.replaceChildren();
    const box = h('div', { class: 'wb-illus' });
    if (a?.status === 'ready' && a.src) {
      const img = h('img', { src: a.src, alt: typeof cmd.caption === 'string' ? cmd.caption : '' });
      box.append(img);
      box.classList.add('is-ready');
      if (fade) img.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 400, easing: 'ease-out', fill: 'backwards' });
    } else if (a?.status === 'failed' || (a?.status === 'ready' && !a.src) || (!live && !a)) {
      // 複習包不會再收到狀態更新：沒生成的照失敗顯示
      box.classList.add('is-failed');
      box.append(h('div', { class: 'wb-illus-failed', text: words.pictureFailed }));
    } else {
      box.classList.add('is-pending');
      box.append(h('div', { class: 'wb-drawing-badge', text: words.drawing }));
    }
    it.el.append(box);
    addCaption(it, cmd.caption);
  }
  function placeContent(cmd, { silent = false } = {}) {
    const speed = pace().speed;
    switch (cmd.do) {
      case 'note': {
        const it = itemFor(cmd);
        const body = h('div', { class: 'wb-board' });
        it.root = parseBoard(String(cmd.html ?? '')).root;
        buildBoard(it.root, body);
        it.el.append(body);
        return { el: it.el, animate: () => [typewriter(it.el, body)] };
      }
      case 'show': {
        if (isPlaceholder(cmd) && isEnded()) {
          dropped.push(cmd);
          return null;
        }
        const it = itemFor(cmd);
        const fadeIn = () => anim(it.el, [{ opacity: 0 }, { opacity: 1 }], 350 / speed)();
        if (isPlaceholder(cmd)) {
          renderPlaceholder(it);
          return { el: it.el, animate: () => [fadeIn()] };
        }
        if (isInteractive(cmd)) {
          renderInteractive(it);
          if (silent) it.widget.finish();
          const { widget } = it;
          return { el: it.el, animate: () => [fadeIn(), widget.untilReady()] };
        }
        if (isPicture(cmd)) {
          renderIllustration(it);
          return { el: it.el, animate: () => [fadeIn()] };
        }
        let ready = null;
        // 繞過驗證寫進檔案的不合格函數圖不畫，只留 caption。結構圖換成手繪版；函數圖維持精確的程式繪製
        if (cmd.as === 'sketch') ready = putDiagram(it, cmd.svg);
        else if (cmd.as === 'plot' && graphProblems(cmd.plot).length === 0) putSvg(it, sanitizeSvg(graphSvg(cmd.plot, `wbg-${hash(cmd.id)}-${cmd.turn}-${cmd.n}`)));
        addCaption(it, cmd.caption);
        const animate = ({ later }) => {
          const shown = it.el.querySelector('svg');
          if (!shown) return [fadeIn()];
          if (cmd.as === 'plot') {
            const curves = [...shown.querySelectorAll('.wb-curve')];
            const out = curves.map((c, i) => anim(c, [{ strokeDasharray: '1 1', strokeDashoffset: 1 }, { strokeDasharray: '1 1', strokeDashoffset: 0 }], 600 / speed, (600 * i) / speed, 'ease-in-out')());
            const pts = shown.querySelector('.wb-points');
            if (curves.length) out.push(penFollow(it.el, (600 * curves.length) / speed, (p) => {
              const k = Math.min(curves.length - 1, Math.floor(p * curves.length));
              const pt = curves[k].getPointAtLength(curves[k].getTotalLength() * (p * curves.length - k));
              const m = curves[k].getScreenCTM();
              return m && localPoint(it.el, m.a * pt.x + m.c * pt.y + m.e, m.b * pt.x + m.d * pt.y + m.f);
            }));
            if (pts) out.push(anim(pts, [{ opacity: 0 }, { opacity: 1 }], 300 / speed, (600 * curves.length) / speed)());
            return out;
          }
          // 先畫不在 data-layer 群組裡的，接著最外層的群組照順序畫；配了講解、還沒講到的群組（later）先藏著
          const layers = topLayers(shown);
          const now = layers.filter((g) => !later.has(g.dataset.layer));
          for (const g of layers) if (!now.includes(g)) g.style.opacity = '0';
          return [drawByPen(it.el, [{ root: shown, skip: new Set(layers) }, ...now.map((root) => ({ root }))], DRAW.cap / speed)];
        };
        if (silent || !ready) return { el: it.el, animate };
        // 等手繪版換好再進場；等的時候先藏起來，不閃一下原圖
        it.el.style.visibility = 'hidden';
        return { el: it.el, ready: ready.then(() => { it.el.style.visibility = ''; }), animate };
      }
      case 'reveal': {
        const it = items.get(cmd.id);
        const shown = it?.el.querySelector('svg');
        const layer = shown && topLayers(shown).find((g) => g.dataset.layer === cmd.layer);
        if (!layer) return null;
        layer.style.opacity = '';
        // 在這句講解的九成時間內畫完
        return { el: it.el, animate: ({ ms }) => [drawByPen(it.el, [{ root: layer }], ms === null ? DRAW.cap / speed : ms * 0.9)] };
      }
      case 'adjust': {
        const widget = items.get(cmd.id)?.widget;
        if (!widget) return null;
        if (silent) widget.finish();
        const { el } = items.get(cmd.id);
        return { el, animate: ({ ms }) => [widget.operate(cmd.set, (ms ?? 0) * OPERATE_PART)] };
      }
      case 'mark': {
        const it = items.get(cmd.on);
        if (!it || !it.root) return null;
        const m = matchBoard(it.root, cmd.words);
        if (!m) return null;
        const body = it.el.querySelector('.wb-board');
        const isMarker = cmd.with === 'marker';
        const groups = m.lines.map(([a, b]) => wrapAtoms(body, a, b, isMarker ? `wb-hl ${HL_COLORS[cmd.color] ?? 'wb-hl-yellow'}` : 'wb-circ-target'));
        if (isMarker) {
          const segs = groups.flat();
          return { el: it.el, marks: segs, animate: () => {
            const widths = segs.map((s) => s.getBoundingClientRect().width || 1);
            const total = widths.reduce((x, y) => x + y, 0);
            let delay = 0;
            const out = segs.map((s, i) => {
              const d = (400 * widths[i]) / total / speed;
              const a = anim(s, [{ backgroundSize: '0% 100%' }, { backgroundSize: '100% 100%' }], d, delay, 'linear')();
              delay += d;
              return a;
            });
            // 筆尖跟著刷痕前端：照寬度比例換算到第幾段、那段的哪裡
            out.push(penFollow(it.el, 400 / speed, (p) => {
              let left = p * total;
              for (let i = 0; i < segs.length; i++) {
                if (left <= widths[i] || i === segs.length - 1) {
                  const r = segs[i].getBoundingClientRect();
                  return localPoint(it.el, r.left + Math.min(r.width, left), r.bottom);
                }
                left -= widths[i];
              }
              return null;
            }));
            return out;
          } };
        }
        const svg = document.createElementNS(SVG_NS, 'svg');
        svg.setAttribute('class', 'wb-ann');
        it.el.append(svg);
        const stroke = CIRCLE_COLORS[cmd.color] ?? CIRCLE_COLORS.blue;
        const targets = groups.flat();
        const seed = hash(`${cmd.on}:${cmd.words}`);
        const ann = {
          svg,
          // 被標的字可能被畫面自動折行切成好幾段：每個視覺行各畫一個橢圓，只包住那一行被標的字
          layout() {
            const base = it.el.getBoundingClientRect();
            const k = it.el.offsetWidth / (base.width || 1);
            const lines = [];
            const rects = targets.flatMap((t) => [...t.getClientRects()]).filter((r) => r.width > 0).sort((a, b) => a.top - b.top);
            for (const r of rects) {
              const line = lines.find((l) => Math.abs((l.y0 + l.y1) / 2 - (r.top + r.bottom) / 2) < Math.min(l.y1 - l.y0, r.height) / 2);
              if (line) Object.assign(line, { x0: Math.min(line.x0, r.left), x1: Math.max(line.x1, r.right), y0: Math.min(line.y0, r.top), y1: Math.max(line.y1, r.bottom) });
              else lines.push({ x0: r.left, x1: r.right, y0: r.top, y1: r.bottom });
            }
            const paths = [...svg.querySelectorAll('path')];
            while (paths.length < lines.length) {
              const path = document.createElementNS(SVG_NS, 'path');
              for (const [a, v] of [['fill', 'none'], ['stroke', stroke], ['stroke-width', '3'], ['stroke-linecap', 'round'], ['pathLength', '1']]) path.setAttribute(a, v);
              svg.append(path);
              paths.push(path);
            }
            paths.splice(lines.length).forEach((p) => p.remove());
            lines.forEach((l, i) => {
              const cx = ((l.x0 + l.x1) / 2 - base.left) * k;
              const cy = ((l.y0 + l.y1) / 2 - base.top) * k;
              // 半徑只比字多一點邊：寬度方向少於半個字，旁邊的字不會被圈進去
              const rx = ((l.x1 - l.x0) / 2) * k + 8;
              const ry = ((l.y1 - l.y0) / 2) * k + 6;
              paths[i].setAttribute('d', handEllipse(cx, cy, rx, ry, seed + i));
            });
          },
        };
        it.anns.push(ann);
        ann.layout();
        return { el: it.el, marks: targets, animate: () => {
          // 一行一行接著畫，總長還是 380ms；筆尖跟著筆劃前端繞圈
          const paths = [...svg.querySelectorAll('path')];
          const each = 380 / Math.max(1, paths.length) / speed;
          const out = paths.map((p, i) => anim(p, [{ strokeDasharray: '1 1', strokeDashoffset: 1 }, { strokeDasharray: '1 1', strokeDashoffset: 0 }], each, each * i, 'ease-out')());
          if (paths.length) {
            out.push(penFollow(it.el, 380 / speed, (p) => {
              const i = Math.min(paths.length - 1, Math.floor(p * paths.length));
              const local = p * paths.length - i;
              const path = paths[i];
              const pt = path.getPointAtLength(path.getTotalLength() * Math.min(1, local));
              return [pt.x, pt.y];
            }));
          }
          return out;
        } };
      }
      default:
        return null;
    }
  }

  /** 把板書裡第 a 到 b 格包進 span；格的定義跟 board.mjs 一樣：文字一字一格、數學式一格。 */
  function wrapAtoms(board, a, b, className) {
    const atoms = [];
    let pos = 0;
    const walk = (n) => {
      for (const ch of [...n.childNodes]) {
        if (ch.nodeType === 3) {
          atoms.push({ node: ch, start: pos, len: ch.data.length });
          pos += ch.data.length;
        } else if (ch.nodeType === 1) {
          if (ch.classList.contains('wb-math')) {
            atoms.push({ node: ch, start: pos, len: 1, math: true });
            pos += 1;
          } else walk(ch);
        }
      }
    };
    walk(board);
    const out = [];
    for (const at of atoms) {
      const s = Math.max(a, at.start) - at.start;
      const e = Math.min(b, at.start + at.len) - at.start;
      if (e <= s) continue;
      let node = at.node;
      if (!at.math) {
        if (s > 0) node = node.splitText(s);
        if (e - s < node.data.length) node.splitText(e - s);
        if (!node.data.trim() && out.length === 0) continue;
      }
      const w = h('span', { class: className });
      node.before(w);
      w.append(node);
      out.push(w);
    }
    return out;
  }

  /** 畫上一條指令的最終樣子並排好列；silent 是不會再播進場動畫。 */
  function place(cmd, opts) {
    const placed = placeContent(cmd, opts);
    // 內容放好就排一次列：鏡頭跟隨要量到排好的位置（之後長高由白板區重排）
    if (placed) view.put(placed.el);
    return placed;
  }
  document.fonts?.addEventListener?.('loadingdone', relayout, { signal });
  // loadingdone 要等全部字型都到；字型是一段一段到的，每到一個文字就可能重新折行，圈選要馬上跟上
  for (const face of document.fonts ?? []) {
    face.loaded.then(() => { if (!signal.aborted) relayout(); }, () => {}); // 載入失敗時文字沒有變
  }
  signal.addEventListener('abort', () => { for (const it of items.values()) clearWidget(it); });

  // ---- 對外的功能 ----
  /**
   * 把一條指令畫上白板，會改到登記表。沒東西可畫時回傳 null，不然是 {el, marks?, ready?, animate}：
   * marks 是被標的字；ready 是手繪版換好的 Promise，換好之前那塊先藏著；animate({later, ms}) 開始進場動畫、回傳每一段，
   * later 是這張圖要等講到才畫的分層（Set），ms 是正在講的那句多長（沒有在講是 null）。
   */
  const draw = (cmd) => place(cmd);
  /** 直接畫成最終的樣子，沒有進場動畫；會改到登記表。 */
  const apply = (cmd) => { place(cmd, { silent: true }); };
  /** 插圖的狀態變了：記下來，白板上正在顯示這張圖時換上去。 */
  function setAsset(key, entry) {
    const prev = assets.get(key);
    assets.set(key, entry);
    if (prev?.status === entry.status && prev?.src === entry.src) return;
    for (const it of items.values()) {
      if (isPicture(it.cmd) && pictureKey(it.cmd) === key) renderIllustration(it, { fade: entry.status === 'ready' });
    }
  }
  /** 收掉還沒做好的互動圖占位（下課了）；只有占位的白板整塊拿掉。 */
  function dropPlaceholders() {
    for (const [id, it] of items) {
      if (!isPlaceholder(it.cmd)) continue;
      dropped.push(it.cmd);
      items.delete(id);
      view.remove(it.el);
    }
  }
  /** 把收掉的占位放回白板（下課沒送成功）。 */
  function restorePlaceholders() {
    for (const cmd of dropped.splice(0)) if (!items.has(cmd.id)) apply(cmd);
  }
  /** 找第一塊符合的內容：match(cmd) 看的是畫它的那條指令。回傳 {el, target()} 或 null，不改任何東西。 */
  function find(match) {
    const it = [...items.values()].find(({ cmd }) => match(cmd));
    return it ? { el: it.el, target: () => targetOf(it.cmd) } : null;
  }
  /** 老師對這張互動圖的操作直接到最後位置。 */
  const finishWidget = (id) => items.get(id)?.widget?.finish();
  /** 圈選照文字現在的位置重畫（文字重新折行之後）。 */
  function relayout() {
    for (const it of items.values()) for (const a of it.anns) a.layout();
  }

  return { draw, apply, setAsset, dropPlaceholders, restorePlaceholders, find, finishWidget, relayout };
}
