// 用筆把一張結構圖依序畫出來：把圖形拆成一筆一筆，照長度算時間。
import { ticker, type Motion } from '../dom.ts';
import { makePen, placePen, shapePoint, type Point } from './pen.ts';

/** 沒配講解時整張圖最多畫多久。 */
export const DRAW_CAP_MS = 4000;
// 筆畫的速度（viewBox 單位／毫秒）、一筆的長短範圍、填色與標籤出現的時間
const SPEED = 0.45;
const STROKE_MS = { min: 90, max: 800 };
const FADE_MS = 180;
const NOT_DRAWN = ['defs', 'marker', 'symbol', 'clipPath', 'mask', 'pattern', 'linearGradient', 'radialGradient', 'title', 'desc'];

/** 依序要畫的一個單位。 */
interface Unit {
  /** 自然速度要多久。 */
  ms: number;
  /** 畫到 p，回傳筆尖在哪個圖形的哪一點；沒有筆尖時 null。 */
  at(p: number): { shape: SVGGraphicsElement; x: number; y: number } | null;
  /** 還原成原本的樣子。 */
  done(): void;
}

/** 最外層的 data-layer 群組（沒有被包在別的群組裡）：逐層畫出的單位。 */
export const topLayers = (svg: Element): SVGGElement[] =>
  [...svg.querySelectorAll<SVGGElement>('g[data-layer]')].filter((g) => !g.parentElement?.closest('[data-layer]'));

/** 藏起來的群組原本在 style 寫的透明度。 */
const hidden = new WeakMap<SVGElement, string>();
/** 先藏起來，之後用 show 放出來。 */
export function hide(el: SVGElement): void {
  if (!hidden.has(el)) hidden.set(el, el.style.opacity);
  el.style.opacity = '0';
}
/** 放出來，回到老師寫的透明度；沒藏過的不動。 */
export function show(el: SVGElement): void {
  const own = hidden.get(el);
  if (own === undefined) return;
  hidden.delete(el);
  el.style.opacity = own;
}

/** 一條 path 拆成一筆一筆（每個大寫 M 起一筆）；手繪風每條線會描兩次，起點終點相近的相鄰兩筆算同一拍、一起畫。 */
function pathBeats(d: string): string[][] {
  if (/m/.test(d)) return [[d]];
  const subs = d.split(/(?=M)/).map((s) => s.trim()).filter(Boolean);
  const ends = (s: string): (number | undefined)[] => {
    const n = (s.match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi) ?? []).map(Number);
    return [n[0], n[1], n.at(-2), n.at(-1)];
  };
  const beats: string[][] = [];
  for (const s of subs) {
    const prev = beats.at(-1);
    const e = ends(s);
    if (prev?.length === 1 && ends(prev[0]).every((v, i) => Math.abs((v ?? NaN) - (e[i] ?? NaN)) < 8)) prev.push(s);
    else beats.push([s]);
  }
  return beats;
}

/** 文字與沒有框線的色塊：淡入。 */
function fadeUnit(el: SVGGraphicsElement, opacity: number, done: () => void): Unit {
  const box = el.localName === 'text' ? el.getBBox() : null;
  return {
    ms: FADE_MS,
    at(p) {
      el.style.visibility = 'visible';
      el.style.opacity = String(opacity * p);
      return box && { shape: el, x: box.x + box.width * p, y: box.y + box.height };
    },
    done,
  };
}

/** 虛線：照原本的花樣排到目前的長度，後面全空。 */
function dashUpTo(dash: number[], seen: number, len: number): string {
  const out: number[] = [];
  for (let sum = 0, j = 0; sum < seen && j < 400; j++) {
    const n = Math.min(dash[j % dash.length] || 1, seen - sum);
    out.push(n);
    sum += n;
  }
  if (out.length % 2 === 0) out.push(0);
  out.push(len + 1);
  return out.join(' ');
}

/** 有線條的圖形：照長度描出來，填色等線畫完才出現。 */
function lineUnits(el: SVGGeometryElement, cs: CSSStyleDeclaration, restore: () => void): Unit[] {
  const dash = cs.strokeDasharray === 'none' ? null : cs.strokeDasharray.split(/[\s,]+/).map(parseFloat);
  const beats = el.localName === 'path' ? pathBeats(el.getAttribute('d') ?? '') : [['']];
  const split = beats.length > 1 || beats[0]?.length > 1;
  const parts: SVGGeometryElement[] = [];
  /** 拆開的筆畫用臨時的 path 畫，全部畫完才換回原本那條。 */
  const partOf = (d: string): SVGGeometryElement => {
    const c = document.importNode(el, false);
    c.removeAttribute('id');
    c.setAttribute('d', d);
    c.dataset.stroke = '';
    c.style.fill = 'none';
    c.style.visibility = 'hidden';
    el.before(c);
    parts.push(c);
    return c;
  };
  return beats.map((subs, b) => {
    const pens = split ? subs.map(partOf) : [el];
    const lens = pens.map((x) => x.getTotalLength());
    return {
      ms: Math.min(STROKE_MS.max, Math.max(STROKE_MS.min, lens[0] / SPEED)),
      at(p) {
        pens.forEach((x, k) => {
          x.style.visibility = 'visible';
          if (!split) x.style.fill = 'none';
          x.style.markerEnd = 'none';
          x.style.strokeDasharray = dash ? dashUpTo(dash, lens[k] * p, lens[k]) : `${lens[k] * p} ${lens[k] + 1}`;
        });
        const { x, y } = pens[0].getPointAtLength(lens[0] * p);
        return { shape: pens[0], x, y };
      },
      done() {
        if (split) for (const x of pens) x.style.strokeDasharray = dash ? cs.strokeDasharray : '';
        if (b < beats.length - 1) return;
        for (const x of parts.splice(0)) x.remove();
        restore();
      },
    };
  });
}

/** 畫得出長度的線；量不到或沒有線時不是。 */
function hasLine(el: SVGGraphicsElement, cs: CSSStyleDeclaration): el is SVGGeometryElement {
  if (!(el instanceof SVGGeometryElement) || cs.stroke === 'none' || !(parseFloat(cs.strokeWidth) > 0)) return false;
  try {
    return el.getTotalLength() > 0;
  } catch {
    return false; // 量不到長度就用淡入
  }
}

/** 要畫的圖形，由前到後；skip 裡的不算。 */
function shapesIn(root: Element, skip: ReadonlySet<Element>): SVGGraphicsElement[] {
  return [...root.children].flatMap((ch) => {
    if (skip.has(ch) || NOT_DRAWN.includes(ch.localName)) return [];
    const whole = ch instanceof SVGGeometryElement || ch.localName === 'text' || ch.localName === 'use';
    return whole && ch instanceof SVGGraphicsElement ? [ch] : shapesIn(ch, skip);
  });
}

/** 把一個群組（或整張底圖）拆成依序要畫的單位，全部先藏起來。 */
function drawUnits(root: Element, skip: ReadonlySet<Element>): Unit[] {
  const shapes = shapesIn(root, skip);
  const units: Unit[] = [];
  const held: Unit[] = []; // 填色：排在同一個父層的線條後面
  shapes.forEach((el, i) => {
    const cs = getComputedStyle(el);
    const style = el.getAttribute('style');
    const restore = (): void => (style === null ? el.removeAttribute('style') : el.setAttribute('style', style));
    const next = shapes.at(i + 1);
    const sameParent = next?.parentNode === el.parentNode;
    if (hasLine(el, cs)) {
      units.push(...lineUnits(el, cs, restore));
      if (!sameParent) units.push(...held.splice(0));
      return;
    }
    const unit = fadeUnit(el, Number(cs.opacity), restore);
    const fillOfNext = el.localName === 'path' && cs.stroke === 'none' && sameParent && next?.localName === 'path';
    if (fillOfNext) held.push(unit);
    else units.push(unit, ...held.splice(0));
  });
  units.push(...held);
  for (const el of shapes) el.style.visibility = 'hidden';
  return units;
}

/** 要畫的一部分；skip 是裡面先不畫的。 */
export interface Part { root: SVGElement; skip?: ReadonlySet<Element> }

/**
 * 用筆把幾個部分依序畫出來。照筆畫長度算時間（speed 是倍數），超過 maxMs 就等比例加快。
 * 做完（或被跳過）時圖還原成原本的樣子。
 */
export function drawByPen(el: HTMLElement, parts: Part[], { speed, maxMs }: { speed: number; maxMs: number }): Motion {
  const groups = parts.map(({ root, skip = new Set() }) => ({ root, units: drawUnits(root, skip) }));
  const list = groups.flatMap(({ root, units }) => units.map((unit) => ({ unit, root })));
  const natural = list.reduce((sum, { unit }) => sum + unit.ms, 0);
  for (const g of groups) if (g.units.length) hide(g.root);
  const pen = makePen();
  pen.style.visibility = 'hidden';
  el.append(pen);
  let i = 0;
  let before = 0;
  return ticker(Math.min(natural / speed, maxMs), (p) => {
    const now = p * natural;
    while (i < list.length && (p >= 1 || before + list[i].unit.ms <= now)) {
      show(list[i].root);
      before += list[i].unit.ms;
      list[i++].unit.done();
    }
    if (p >= 1) {
      for (const g of groups) show(g.root);
      pen.remove();
      return;
    }
    if (i >= list.length) return;
    const { unit, root } = list[i];
    show(root);
    const tip = unit.at((now - before) / unit.ms);
    pen.style.visibility = tip ? 'visible' : 'hidden';
    const at: Point | null = tip && shapePoint(el, tip.shape, tip.x, tip.y);
    if (at) placePen(pen, at);
  });
}
