// 結構圖 SVG 送出時的檢查。只有純函式：沒有副作用、不丟錯。
import { SVG_FORBIDDEN } from '../rules.ts';

/** viewBox 的寬高範圍。 */
const VIEWBOX = { w: [240, 680], h: [180, 480] };
const within = (v: number, [min, max]: number[]): boolean => v >= min && v <= max;

function rootProblems(svg: string): string[] {
  const root = /^\s*(?:<\?xml[^>]*>\s*)?(?:<!--[\s\S]*?-->\s*)*<svg\b([^>]*)>/i.exec(svg);
  if (!root) return ['svg 的根元素要是 <svg>'];
  const vb = /\bviewBox\s*=\s*(?:"([^"]*)"|'([^']*)')/.exec(root[1]);
  const written = vb ? vb[1] ?? vb[2] : null;
  const nums = written === null ? [] : written.trim().split(/[\s,]+/).map(Number);
  const [x, y, width, height] = nums;
  if (nums.length === 4 && x === 0 && y === 0 && within(width, VIEWBOX.w) && within(height, VIEWBOX.h)) return [];
  const range = `W 在 ${VIEWBOX.w.join('–')}、H 在 ${VIEWBOX.h.join('–')}（建議 0 0 400 300）`;
  return [`svg 根元素的 viewBox 要是 0 0 W H，${range}，收到 ${JSON.stringify(written)}`];
}

function attributeProblems(attributes: string): string[] {
  const p: string[] = [];
  for (const a of attributes.matchAll(/([^\s=/"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) {
    const name = a[1];
    const value = a[2] ?? a[3] ?? a[4] ?? '';
    if (/^on/i.test(name)) p.push(`svg 不可以有 ${name} 屬性`);
    if (/^(xlink:)?href$/i.test(name) && !value.trim().startsWith('#')) p.push(`svg 的 ${name} 只能指向 # 開頭的內部錨點：${value}`);
    if (/url\(\s*(?!['"]?\s*#)/i.test(value)) p.push(`svg 的 ${name} 裡 url( 只能指向 # 開頭的內部錨點`);
  }
  return p;
}

/** 結構圖 SVG 的問題：根元素 viewBox、危險元素與屬性。 */
export function svgProblems(svg: string): string[] {
  const p = rootProblems(svg);
  const body = svg.replace(/<!--[\s\S]*?-->/g, '');
  for (const m of body.matchAll(/<\s*\/?\s*([A-Za-z][\w:.-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g)) {
    const local = (m[1].split(':').at(-1) ?? '').toLowerCase();
    if (SVG_FORBIDDEN.includes(local)) p.push(`svg 不可以有 <${m[1]}> 元素`);
    p.push(...attributeProblems(m[2]));
  }
  return [...new Set(p)];
}

/** 最外層 data-layer 群組的名稱，照文件順序（跟播放器的 topLayers 同一個定義）。 */
export function outerLayers(svg: string): string[] {
  const names: string[] = [];
  const open: boolean[] = []; // 目前打開的 <g>：是不是有 data-layer
  for (const m of svg.replace(/<!--[\s\S]*?-->/g, '').matchAll(/<(\/?)g\b((?:[^>"']|"[^"]*"|'[^']*')*)>/gi)) {
    if (m[1]) {
      open.pop();
      continue;
    }
    const d = /\bdata-layer\s*=\s*(?:"([^"]*)"|'([^']*)')/.exec(m[2]);
    if (d && !open.includes(true)) names.push(d[1] ?? d[2]);
    if (!/\/\s*$/.test(m[2])) open.push(Boolean(d));
  }
  return names;
}
