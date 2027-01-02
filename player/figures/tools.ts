// 幾種圖共用的畫圖工具。SVG 只能從這裡放上白板，一定先經過 view/svg.ts 清理。
import { h, type Motion } from '../dom.ts';
import type { Item } from '../ink/item.ts';
import { anim, FADE_IN, hash } from '../ink/pen.ts';
import { roughen } from '../ink/rough.ts';
import { sanitizeSvg } from '../view/svg.ts';

const FIGURE_MAX_W = 480;
const FADE_MS = 350;

/** 整塊淡入；speed 是速度倍數。 */
export const fadeIn = (it: Item, speed: number): Motion => anim(it.el, FADE_IN, FADE_MS / speed);

/** 圖下面的說明；沒有字就不放。 */
export function addCaption(it: Item, text: unknown): void {
  if (typeof text === 'string' && text) it.el.append(h('figcaption', { text }));
}

/** viewBox 的寬度；讀不到時當成 680（函數圖的固定寬度）。 */
function viewBoxWidth(svg: SVGSVGElement): number {
  const n = (svg.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number);
  return n.length === 4 && n[2] > 0 ? n[2] : 680;
}
/** 清理後放上去；沒有可用的 SVG 時 null。 */
export function putSvg(it: Item, markup: unknown): SVGSVGElement | null {
  const svg = typeof markup === 'string' ? sanitizeSvg(markup) : null;
  if (!svg) return null;
  svg.style.width = `${Math.min(FIGURE_MAX_W, viewBoxWidth(svg))}px`;
  it.el.append(svg);
  return svg;
}
/** 現在放著的 SVG。 */
export const svgIn = (it: Item): SVGSVGElement | null => it.el.querySelector('svg');

/** 放上結構圖，再換成手繪版；回傳換好的 Promise。沒換成時留著原圖，在圖下面用 failed 說明。沒有可用的 SVG 時 null。 */
export function putDiagram(it: Item, markup: unknown, failed: string): Promise<void> | null {
  const svg = putSvg(it, markup);
  return svg && roughen(svg, hash(`${it.cmd.id}:${it.cmd.turn}`)).then((out) => {
    if (!svg.isConnected) return;
    if (!out) return it.el.append(h('div', { class: 'wb-figure-failed', text: failed }));
    out.style.width = svg.style.width;
    svg.replaceWith(out);
  });
}
