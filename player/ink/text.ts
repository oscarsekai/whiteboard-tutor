// 板書：把解析好的內容放上去、逐字寫出、把一段字包起來。
import katex from 'katex';
import { letteredList, type BoardNode } from '../../shared/board/board.ts';
import { h, ticker, type Motion } from '../dom.ts';
import { localPoint, makePen, placePen } from './pen.ts';

function mathSpan(tex: string): HTMLElement {
  const span = h('span', { class: 'wb-math', 'data-tex': tex, text: `$${tex}$` });
  try {
    katex.render(tex, span, { throwOnError: false });
  } catch {
    // KaTeX 失敗時保留原始式子
  }
  return span;
}

/** 把解析好的板書放進 parent。 */
export function buildBoard(node: BoardNode, parent: HTMLElement): void {
  if (node.pieces) {
    parent.append(...node.pieces.map((p) => (p.kind === 'text' ? document.createTextNode(p.s) : mathSpan(p.tex))));
    return;
  }
  for (const ch of node.children) {
    if (ch.pieces) {
      buildBoard(ch, parent);
      continue;
    }
    const el = document.createElement(ch.tag);
    if (ch.color) el.style.color = ch.color;
    if (letteredList(ch)) el.classList.add('wb-lettered'); // 選項自己有 A、B，不再加 1、2
    buildBoard(ch, el);
    parent.append(el);
  }
}

/** 一次出現的東西：一個字（連同它前面的空白）、一整段數學式或 code。全部先藏起來。 */
function typingUnits(board: HTMLElement): HTMLElement[][] {
  const units: HTMLElement[][] = [];
  let blanks: HTMLElement[] = []; // 還沒跟著字出現的空白
  const push = (el: HTMLElement): void => {
    units.push([...blanks, el]);
    blanks = [];
  };
  const walk = (node: Node): void => {
    for (const ch of [...node.childNodes]) {
      if (ch instanceof Text) {
        const spans = Array.from(ch.data, (c) => h('span', { class: 'wb-ch wb-unrev', text: c }));
        for (const span of spans) {
          if (/\S/.test(span.textContent)) push(span);
          else blanks.push(span);
        }
        ch.replaceWith(...spans);
      } else if (ch instanceof HTMLElement) {
        if (ch.classList.contains('wb-math') || ch.localName === 'code' || ch.localName === 'pre') {
          ch.classList.add('wb-unrev');
          push(ch);
        } else walk(ch);
      }
    }
  };
  walk(board);
  return units;
}

/**
 * 板書逐字寫出，每秒 perSecond 個字：照閱讀順序一個字一個字出現，KaTeX 數學式與 code 片段整段一起出現；
 * 字尾跟著白板筆。寫完拿掉逐字的包裝，螢光筆與圈選照原本的文字節點比對。
 */
export function typewriter(el: HTMLElement, board: HTMLElement, perSecond: number): Motion {
  const units = typingUnits(board);
  // 清單項目的圓點、編號等那一項寫出第一個字才出現
  for (const li of board.querySelectorAll('li')) li.classList.add('wb-li-unrev');
  const pen = makePen();
  el.append(pen);
  let shown = 0;
  const show = (u: HTMLElement[]): void => {
    for (const n of u) n.classList.remove('wb-unrev');
    // 前面帶的空白可能還在上一項裡，看這格真正的字落在哪一項（連同外層清單的項目）
    let li = u.at(-1)?.closest('li');
    while (li && board.contains(li)) {
      li.classList.remove('wb-li-unrev');
      li = li.parentElement?.closest('li');
    }
  };
  const finish = (): void => {
    for (const u of board.querySelectorAll('.wb-unrev')) u.classList.remove('wb-unrev');
    for (const li of board.querySelectorAll('.wb-li-unrev')) li.classList.remove('wb-li-unrev');
    for (const s of board.querySelectorAll('.wb-ch')) s.replaceWith(s.textContent);
    board.normalize();
    pen.remove();
  };
  return ticker((units.length / perSecond) * 1000, (p) => {
    if (p >= 1) return finish();
    const n = Math.min(units.length, Math.floor(p * units.length) + 1);
    while (shown < n) show(units[shown++]);
    const last = units.at(shown - 1)?.at(-1);
    const r = last && [...last.getClientRects()].at(-1);
    if (r) placePen(pen, localPoint(el, r.right, r.bottom));
  });
}

/** 把板書裡第 a 到 b 格包進 span；格的定義跟 board.ts 一樣：文字一字一格、數學式一格。 */
export function wrapAtoms(board: HTMLElement, [a, b]: [from: number, to: number], className: string): HTMLElement[] {
  const atoms: { node: Text | HTMLElement; start: number; len: number }[] = [];
  let pos = 0;
  const add = (node: Text | HTMLElement, len: number): void => {
    atoms.push({ node, start: pos, len });
    pos += len;
  };
  const walk = (n: Node): void => {
    for (const ch of [...n.childNodes]) {
      if (ch instanceof Text) add(ch, ch.data.length);
      else if (ch instanceof HTMLElement && ch.classList.contains('wb-math')) add(ch, 1);
      else walk(ch);
    }
  };
  walk(board);
  const out: HTMLElement[] = [];
  for (const at of atoms) {
    const s = Math.max(a, at.start) - at.start;
    const e = Math.min(b, at.start + at.len) - at.start;
    if (e <= s) continue;
    let { node } = at;
    if (node instanceof Text) {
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
