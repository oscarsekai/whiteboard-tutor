// 結構圖手繪化。轉換出錯就顯示原圖。
import { Svg2Roughjs } from 'svg2roughjs';
import { h } from '../dom.ts';
import { SVG_NS } from '../view/svg.ts';
import { topLayers } from './strokes.ts';

/** 只留下第 keep 層（-1 是底圖）：其他最外層群組刪掉；轉某一層時，不在那層裡、也不是它祖先的圖形也刪掉。 */
function onlyLayer(svg: SVGSVGElement, keep: number): SVGSVGElement {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  const layers = topLayers(clone);
  layers.forEach((g, i) => { if (i !== keep) g.remove(); });
  if (keep < 0) return clone;
  const target = layers[keep];
  const prune = (el: Element): void => {
    for (const child of [...el.children]) {
      if (child === target || child.localName === 'defs' || child.localName === 'marker') continue;
      if (child.contains(target)) prune(child);
      else child.remove();
    }
  };
  prune(clone);
  return clone;
}

/** 在 host 裡把一張圖轉成手繪的線條。 */
async function sketched(src: SVGSVGElement, host: HTMLElement, seed: number): Promise<ChildNode[]> {
  host.replaceChildren(src);
  const out = document.createElementNS(SVG_NS, 'svg');
  host.append(out);
  const c = new Svg2Roughjs(out);
  c.svg = src;
  c.roughConfig = { roughness: 1, bowing: 1, fillStyle: 'solid' };
  c.fontFamily = getComputedStyle(document.documentElement).getPropertyValue('--hand').trim() || 'Iansui, cursive';
  c.randomize = false;
  c.seed = seed;
  c.sketchPatterns = false;
  await c.sketch();
  return [...out.childNodes];
}

/**
 * 把一張結構圖轉成手繪風。為了保留「逐層畫出」，不在群組裡的內容和每個最外層 data-layer 群組各自轉換，
 * 再組回一張 SVG：底圖一個 <g>，每個群組一個 <g data-layer>。轉換失敗回傳 null。
 */
export async function roughen(svg: SVGSVGElement, seed: number): Promise<SVGSVGElement | null> {
  try {
    const layers = topLayers(svg);
    const host = h('div', { class: 'wb-rough-src' });
    document.body.append(host);
    const result = document.createElementNS(SVG_NS, 'svg');
    for (const name of ['viewBox', 'preserveAspectRatio']) {
      const value = svg.getAttribute(name);
      if (value !== null) result.setAttribute(name, value);
    }
    result.setAttribute('class', 'wb-rough');
    const base = document.createElementNS(SVG_NS, 'g');
    base.append(...await sketched(onlyLayer(svg, -1), host, seed));
    result.append(base);
    for (const [i, layer] of layers.entries()) {
      const g = document.createElementNS(SVG_NS, 'g');
      g.setAttribute('data-layer', layer.getAttribute('data-layer') ?? '');
      if (layer.id) g.id = layer.id;
      g.append(...await sketched(onlyLayer(svg, i), host, seed));
      result.append(g);
    }
    host.remove();
    return result;
  } catch {
    document.querySelector('.wb-rough-src')?.remove();
    return null;
  }
}
