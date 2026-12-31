// 清理老師寫的 SVG。每一種圖放上白板的 SVG 都要先經過這裡，不能自己放。
import { SVG_FORBIDDEN } from '../../shared/rules.ts';

export const SVG_NS = 'http://www.w3.org/2000/svg';

/** 清理 SVG：移除不屬於 SVG 的元素，再照危險清單移除元素與屬性。讀不到 SVG 時 null。 */
export function sanitizeSvg(markup: string): SVGSVGElement | null {
  let doc = new DOMParser().parseFromString(markup, 'image/svg+xml');
  let svg: Element | null = doc.documentElement;
  // 沒寫 xmlns 時，元素不算 SVG；改用 HTML 的讀法
  if (!svg || svg.localName !== 'svg' || svg.namespaceURI !== SVG_NS || doc.getElementsByTagName('parsererror').length) {
    doc = new DOMParser().parseFromString(markup, 'text/html');
    svg = doc.querySelector('svg');
  }
  if (!svg) return null;
  const walk = (el: Element): void => {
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
  const copy = document.importNode(svg, true);
  return copy instanceof SVGSVGElement ? copy : null;
}
