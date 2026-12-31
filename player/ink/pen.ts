// 白板筆與進場動畫：筆的圖示、筆尖跟著走、手繪的圈。給資料就回結果，不記任何狀態。
import { h, ticker, type Motion } from '../dom.ts';

/** 元素自己的座標。 */
export type Point = [x: number, y: number];

// 斜放的白板筆：筆尖在圖示的這個位置，筆身往右上斜
const PEN_TIP: Point = [9, 34];
const PEN_ICON = '<svg viewBox="0 0 40 40" aria-hidden="true"><g transform="rotate(38 20 20)">'
  + '<rect x="15" y="2" width="10" height="27" rx="3" fill="#2A3140"/><rect x="15" y="21" width="10" height="4" fill="#B4472A"/>'
  + '<path d="M16 29h8l-2.5 7h-3z" fill="#E6DCC3"/><path d="M18.6 34.5h2.8l-1.4 3.6z" fill="#2A3140"/></g></svg>';

/** 做一支白板筆，還沒放進頁面。 */
export function makePen(): HTMLElement {
  const pen = h('div', { class: 'wb-pen' });
  pen.innerHTML = PEN_ICON;
  return pen;
}
/** 把筆尖放在這一點。 */
export function placePen(pen: HTMLElement, [x, y]: Point): void {
  pen.style.transform = `translate(${x - PEN_TIP[0]}px, ${y - PEN_TIP[1]}px)`;
}

/** 把畫面上的一點換成元素自己的座標：鏡頭縮放時也對。 */
export function localPoint(el: HTMLElement, x: number, y: number): Point {
  const base = el.getBoundingClientRect();
  const k = el.offsetWidth / (base.width || 1);
  return [(x - base.left) * k, (y - base.top) * k];
}
/** shape 自己座標裡的一點，換成 el 的座標；shape 沒有顯示時 null。 */
export function shapePoint(el: HTMLElement, shape: SVGGraphicsElement, x: number, y: number): Point | null {
  const m = shape.getScreenCTM();
  return m && localPoint(el, m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f);
}

/** 筆尖跟著 point(p) 走；回傳 null 時先藏起來。畫完筆消失。 */
export function penFollow(el: HTMLElement, duration: number, point: (p: number) => Point | null): Motion {
  const pen = makePen();
  el.append(pen);
  return ticker(duration, (p) => {
    if (p >= 1) return pen.remove();
    const at = point(p);
    pen.style.visibility = at ? '' : 'hidden';
    if (at) placePen(pen, at);
  });
}

/** 一段進場動畫；delay 之前維持第一格的樣子。 */
export function anim(el: Element, frames: Keyframe[], duration: number, delay = 0, easing = 'cubic-bezier(.22,1,.36,1)'): Motion {
  return el.animate(frames, { duration, delay, easing, fill: 'backwards' });
}
export const FADE_IN: Keyframe[] = [{ opacity: 0 }, { opacity: 1 }];
/** 沿著線畫出來；線要設 pathLength 是 1。 */
export const ALONG_LINE: Keyframe[] = [{ strokeDasharray: '1 1', strokeDashoffset: 1 }, { strokeDasharray: '1 1', strokeDashoffset: 0 }];

/** 固定的雜湊：同一段字每次都得到同一個形狀。 */
export const hash = (s: string): number => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 2147483647, 7);

/** 不規則的手繪橢圓（起終點微重疊），以 seed 固定形狀；回傳 path 的 d。 */
export function handEllipse([cx, cy]: Point, [rx, ry]: Point, seed: number): string {
  let s = seed || 1;
  const rand = (): number => ((s = (s * 16807) % 2147483647) / 2147483647);
  const pts: Point[] = [];
  const n = 40;
  const start = -Math.PI * 0.62;
  for (let i = 0; i <= n; i++) {
    const t = start + (i / n) * Math.PI * 2.12;
    // 輕微不規則加上終點稍微外擴，像手畫的圈；幅度小，圈不到旁邊的字
    const wobble = 1 + (rand() - 0.5) * 0.03 + (i / n) * 0.02;
    pts.push([cx + Math.cos(t) * rx * wobble, cy + Math.sin(t) * ry * wobble]);
  }
  const at = (x: number, y: number): string => `${x.toFixed(1)} ${y.toFixed(1)}`;
  let d = `M${at(...pts[0])}`;
  for (let i = 1; i < pts.length - 1; i++) {
    d += ` Q${at(...pts[i])} ${at((pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2)}`;
  }
  return d;
}
