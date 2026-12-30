// 畫筆：清理 SVG、算筆畫、手繪線條、白板筆的圖示。給資料就回結果，不記任何狀態。
import { SVG_FORBIDDEN } from '../lib/shared/rules.mjs';
import { h } from './dom.js';

export const SVG_NS = 'http://www.w3.org/2000/svg';
// 筆畫圖的速度（viewBox 單位／毫秒）、一筆的長短範圍、填色與標籤出現的時間、沒配講解時整張圖最多畫多久
export const DRAW = { speed: 0.45, min: 90, max: 800, fade: 180, cap: 4000 };

/** 清理結構圖 SVG：移除不屬於 SVG 的元素，再照危險清單移除元素與屬性。 */
export function sanitizeSvg(markup) {
  let doc = new DOMParser().parseFromString(markup, 'image/svg+xml');
  let svg = doc.documentElement;
  // 沒寫 xmlns 時，元素不算 SVG；改用 HTML 的讀法
  if (!svg || svg.localName !== 'svg' || svg.namespaceURI !== SVG_NS || doc.getElementsByTagName('parsererror').length) {
    doc = new DOMParser().parseFromString(markup, 'text/html');
    svg = doc.querySelector('svg');
  }
  if (!svg) return null;
  const walk = (el) => {
    for (const child of [...el.children]) {
      if (child.namespaceURI !== SVG_NS || SVG_FORBIDDEN.includes(child.localName.toLowerCase())) child.remove();
      else walk(child);
    }
    for (const attr of [...el.attributes]) {
      const name = attr.name.toLowerCase();
      const bad = name.startsWith('on')
        || ((name === 'href' || name === 'xlink:href') && !attr.value.trim().startsWith('#'))
        || /url\(\s*(?!['"]?\s*#)/i.test(attr.value);
      if (bad) el.removeAttribute(attr.name);
    }
  };
  walk(svg);
  return document.importNode(svg, true);
}

/** viewBox 的寬度；讀不到時當成 680（函數圖的固定寬度）。 */
export const viewBoxWidth = (svg) => {
  const n = String(svg.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number);
  return n.length === 4 && n[2] > 0 ? n[2] : 680;
};

/** 最外層的 data-layer 群組（沒有被包在別的群組裡）：逐層畫出的單位。 */
export const topLayers = (svg) => [...svg.querySelectorAll('g[data-layer]')].filter((g) => !g.parentElement.closest('[data-layer]'));

/** 一條 path 拆成一筆一筆（每個大寫 M 起一筆）；手繪風每條線會描兩次，起點終點相近的相鄰兩筆算同一拍、一起畫。 */
function pathBeats(d) {
  if (/m/.test(d)) return [[d]];
  const subs = d.split(/(?=M)/).map((s) => s.trim()).filter(Boolean);
  const ends = (s) => {
    const n = (s.match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi) ?? []).map(Number);
    return [n[0], n[1], n.at(-2), n.at(-1)];
  };
  const beats = [];
  for (const s of subs) {
    const prev = beats.at(-1);
    const e = ends(s);
    if (prev?.length === 1 && ends(prev[0]).every((v, i) => Math.abs(v - e[i]) < 8)) prev.push(s);
    else beats.push([s]);
  }
  return beats;
}

/**
 * 把一個群組（或整張底圖）拆成依序要畫的單位，全部先藏起來。每個單位有 ms（自然速度要多久）、
 * at(p)（畫到 p，回傳筆尖在 svg 裡的 [x, y, 所屬元素]）、done()（還原成原本的樣子）。
 * 有線條的圖形照長度描出來，同一個圖形的填色等線畫完才淡入；文字與沒有框線的色塊淡入。
 */
export function drawUnits(root, skip) {
  const leaves = [];
  const walk = (el) => {
    for (const ch of el.children) {
      if (skip.has(ch) || ['defs', 'marker', 'symbol', 'clipPath', 'mask', 'pattern', 'linearGradient', 'radialGradient', 'title', 'desc'].includes(ch.localName)) continue;
      if (ch.localName === 'text' || ch instanceof SVGGeometryElement || ch.localName === 'use') leaves.push(ch);
      else walk(ch);
    }
  };
  walk(root);
  const units = [];
  const held = []; // 填色：排在同一個父層的線條後面
  for (const [i, el] of leaves.entries()) {
    const cs = getComputedStyle(el);
    const style = el.getAttribute('style');
    const restore = () => (style === null ? el.removeAttribute('style') : el.setAttribute('style', style));
    const opacity = Number(cs.opacity);
    let length = 0;
    if (el instanceof SVGGeometryElement && cs.stroke !== 'none' && parseFloat(cs.strokeWidth) > 0) {
      try {
        length = el.getTotalLength();
      } catch {
        // 量不到長度就用淡入
      }
    }
    if (!length) {
      const box = el.localName === 'text' ? el.getBBox() : null;
      const unit = {
        ms: DRAW.fade,
        at(p) {
          el.style.visibility = 'visible';
          el.style.opacity = String(opacity * p);
          return box && [box.x + box.width * p, box.y + box.height, el];
        },
        done: restore,
      };
      const next = leaves[i + 1];
      if (el.localName !== 'text' && cs.stroke === 'none' && next?.parentNode === el.parentNode && next.localName === 'path' && el.localName === 'path') held.push(unit);
      else units.push(unit, ...held.splice(0));
    } else {
      const dash = cs.strokeDasharray === 'none' ? null : cs.strokeDasharray.split(/[\s,]+/).map(parseFloat);
      const beats = el.localName === 'path' ? pathBeats(el.getAttribute('d') ?? '') : [[null]];
      const split = beats.length > 1 || beats[0]?.length > 1;
      let parts = [];
      beats.forEach((subs, b) => {
        // 拆開的筆畫用臨時的 path 畫，全部畫完才換回原本那條
        const pens = split ? subs.map((d) => {
          const c = el.cloneNode(false);
          c.removeAttribute('id');
          c.setAttribute('d', d);
          c.dataset.stroke = '';
          c.style.fill = 'none';
          c.style.visibility = 'hidden';
          el.before(c);
          return c;
        }) : [el];
        parts.push(...pens);
        const lens = pens.map((x) => x.getTotalLength());
        units.push({
          ms: Math.min(DRAW.max, Math.max(DRAW.min, lens[0] / DRAW.speed)),
          at(p) {
            pens.forEach((x, k) => {
              const len = lens[k];
              const seen = len * p;
              x.style.visibility = 'visible';
              if (!split) x.style.fill = 'none';
              x.style.markerEnd = 'none';
              if (!dash) x.style.strokeDasharray = `${seen} ${len + 1}`;
              else {
                // 虛線：照原本的花樣排到目前的長度，後面全空
                const out = [];
                for (let sum = 0, j = 0; sum < seen && j < 400; j++) {
                  const n = Math.min(dash[j % dash.length] || 1, seen - sum);
                  out.push(n);
                  sum += n;
                }
                if (out.length % 2 === 0) out.push(0);
                out.push(len + 1);
                x.style.strokeDasharray = out.join(' ');
              }
            });
            const pt = pens[0].getPointAtLength(lens[0] * p);
            return [pt.x, pt.y, pens[0]];
          },
          done() {
            for (const x of pens) if (split) x.style.strokeDasharray = dash ? cs.strokeDasharray : '';
            if (b < beats.length - 1) return;
            if (split) parts.forEach((x) => x.remove());
            parts = [];
            restore();
          },
        });
      });
      if (leaves[i + 1]?.parentNode !== el.parentNode) units.push(...held.splice(0));
    }
  }
  units.push(...held);
  for (const el of leaves) el.style.visibility = 'hidden';
  return units;
}

// ---- 結構圖手繪化：沒有 svg2roughjs 或轉換出錯就顯示原圖 ----
/**
 * 把一張結構圖轉成手繪風。為了保留「逐層畫出」，不在群組裡的內容和每個最外層 data-layer 群組各自轉換，
 * 再組回一張 SVG：底圖一個 <g>，每個群組一個 <g data-layer>。轉換失敗回傳 null。
 */
export async function roughen(svg, seed) {
  const lib = window.svg2roughjs;
  if (!lib?.Svg2Roughjs) return null;
  try {
    const layers = topLayers(svg);
    // 只留下第 keep 層（-1 是底圖）：其他最外層群組刪掉；轉某一層時，不在那層裡、也不是它祖先的圖形也刪掉
    const pick = (keep) => {
      const clone = svg.cloneNode(true);
      const cl = topLayers(clone);
      cl.forEach((g, i) => { if (i !== keep) g.remove(); });
      if (keep >= 0) {
        const target = cl[keep];
        const prune = (el) => {
          for (const child of [...el.children]) {
            if (child === target || child.localName === 'defs' || child.localName === 'marker') continue;
            if (child.contains(target)) prune(child);
            else child.remove();
          }
        };
        prune(clone);
      }
      return clone;
    };
    const host = h('div', { class: 'wb-rough-src' });
    document.body.append(host);
    const convert = async (src) => {
      host.replaceChildren(src);
      const out = document.createElementNS(SVG_NS, 'svg');
      host.append(out);
      const c = new lib.Svg2Roughjs(out);
      c.svg = src;
      c.roughConfig = { roughness: 1, bowing: 1, fillStyle: 'solid' };
      c.fontFamily = getComputedStyle(document.documentElement).getPropertyValue('--hand').trim() || 'Iansui, cursive';
      c.randomize = false;
      c.seed = seed;
      c.sketchPatterns = false;
      await c.sketch();
      return [...out.childNodes];
    };
    const result = document.createElementNS(SVG_NS, 'svg');
    for (const a of ['viewBox', 'preserveAspectRatio']) if (svg.hasAttribute(a)) result.setAttribute(a, svg.getAttribute(a));
    result.setAttribute('class', 'wb-rough');
    const base = document.createElementNS(SVG_NS, 'g');
    base.append(...await convert(pick(-1)));
    result.append(base);
    for (let i = 0; i < layers.length; i++) {
      const g = document.createElementNS(SVG_NS, 'g');
      g.setAttribute('data-layer', layers[i].getAttribute('data-layer'));
      if (layers[i].id) g.id = layers[i].id;
      g.append(...await convert(pick(i)));
      result.append(g);
    }
    host.remove();
    return result;
  } catch {
    document.querySelector('.wb-rough-src')?.remove();
    return null;
  }
}

/** 不規則的手繪橢圓（起終點微重疊），以 seed 固定形狀。 */
export function handEllipse(cx, cy, rx, ry, seed) {
  let s = seed || 1;
  const rand = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const pts = [];
  const n = 40;
  const start = -Math.PI * 0.62;
  for (let i = 0; i <= n; i++) {
    const t = start + (i / n) * Math.PI * 2.12;
    // 輕微不規則加上終點稍微外擴，像手畫的圈；幅度小，圈不到旁邊的字
    const wobble = 1 + (rand() - 0.5) * 0.03 + (i / n) * 0.02;
    pts.push([cx + Math.cos(t) * rx * wobble, cy + Math.sin(t) * ry * wobble]);
  }
  let d = `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const mx = (pts[i][0] + pts[i + 1][0]) / 2;
    const my = (pts[i][1] + pts[i + 1][1]) / 2;
    d += ` Q${pts[i][0].toFixed(1)} ${pts[i][1].toFixed(1)} ${mx.toFixed(1)} ${my.toFixed(1)}`;
  }
  return d;
}

/** 固定的雜湊：同一段字每次都得到同一個形狀。 */
export const hash = (s) => [...String(s)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 2147483647, 7);

// 斜放的白板筆：筆尖在圖示的這個位置，筆身往右上斜
const PEN_TIP = [9, 34];
/** 做一支白板筆，還沒放進頁面。 */
export function makePen() {
  const pen = h('div', { class: 'wb-pen' });
  pen.innerHTML = '<svg viewBox="0 0 40 40" aria-hidden="true"><g transform="rotate(38 20 20)"><rect x="15" y="2" width="10" height="27" rx="3" fill="#2A3140"/><rect x="15" y="21" width="10" height="4" fill="#B4472A"/><path d="M16 29h8l-2.5 7h-3z" fill="#E6DCC3"/><path d="M18.6 34.5h2.8l-1.4 3.6z" fill="#2A3140"/></g></svg>';
  return pen;
}

/** 把筆尖放在元素座標 (x, y)。 */
export const placePen = (pen, x, y) => {
  pen.style.transform = `translate(${x - PEN_TIP[0]}px, ${y - PEN_TIP[1]}px)`;
};
