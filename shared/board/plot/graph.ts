// 函數圖：規格驗證與 SVG 排版。播放器依函數式算點畫出，不靠手寫座標。
// 只有純函式：沒有副作用。播放器打包時拿掉 import，改由排在前面的 expr.ts 與 rules.ts 提供。
import { compileExpr } from './expr.ts';
import { escapeHtml } from '../../rules.ts';

export const CURVE_COLORS: Record<string, string> = { blue: '#2563A8', red: '#B4472A', green: '#3B7D4F' };
const INK = '#2A3140';
const AXIS = { stroke: '#8A93A6', 'stroke-width': 1.6 };
const GRID = { stroke: '#E9E9E9', 'stroke-width': 1 };
const TICK = { 'font-size': 12, fill: '#6B7280' };
const PLOT = { x0: 56, x1: 656, y0: 20, y1: 340 };
const SAMPLES = 401;

/** 合格的函數圖。 */
export interface GraphSpec {
  xRange: [number, number];
  yRange: [number, number];
  xLabel?: string;
  yLabel?: string;
  curves: { expr: string; color: string; label?: string }[];
  points?: { x: number; y: number; label?: string; hollow?: boolean }[];
}

const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isRange = (r: unknown): r is [number, number] => Array.isArray(r) && r.length === 2 && r.every(isNumber);
const optString = (v: unknown): boolean => v === undefined || typeof v === 'string';
/** 物件的欄位；不是物件時 null。 */
const fieldsOf = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' ? { ...v } : null);

function curveProblems(curve: unknown, i: number): string[] {
  const c = fieldsOf(curve);
  if (!c) return [`curves[${i}] 要是物件`];
  const p: string[] = [];
  const r = compileExpr(c.expr);
  if (!r.ok) p.push(`curves[${i}].expr「${c.expr}」：${r.error}`);
  if (!Object.hasOwn(CURVE_COLORS, String(c.color))) p.push(`curves[${i}].color 只能是 blue、red、green`);
  if (!optString(c.label)) p.push(`curves[${i}].label 要是字串`);
  return p;
}

function pointProblems(point: unknown, i: number): string[] {
  const pt = fieldsOf(point);
  if (!pt || !isNumber(pt.x) || !isNumber(pt.y)) return [`points[${i}] 要有數字 x、y`];
  const ok = optString(pt.label) && (pt.hollow === undefined || typeof pt.hollow === 'boolean');
  return ok ? [] : [`points[${i}] 的 label 要是字串、hollow 要是布林值`];
}

/** 回傳問題清單；空陣列代表合格。不丟錯。 */
export function graphProblems(given: unknown): string[] {
  const spec = Array.isArray(given) ? null : fieldsOf(given);
  if (!spec) return ['as 是 plot 時要帶 plot 物件（座標範圍與曲線）'];
  const p: string[] = [];
  for (const key of ['xRange', 'yRange']) {
    const range = spec[key];
    if (!isRange(range)) p.push(`plot.${key} 要是兩個數字 [小, 大]`);
    else if (!(range[0] < range[1])) p.push(`plot.${key} 要由小到大：${JSON.stringify(range)}`);
  }
  if (!optString(spec.xLabel) || !optString(spec.yLabel)) p.push('plot.xLabel、yLabel 要是字串');
  if (!Array.isArray(spec.curves) || spec.curves.length === 0) p.push('plot.curves 至少要有一條曲線');
  else p.push(...spec.curves.flatMap(curveProblems));
  if (spec.points === undefined) return p;
  if (!Array.isArray(spec.points)) p.push('plot.points 要是陣列');
  else p.push(...spec.points.flatMap(pointProblems));
  return p;
}

/** 格線間距：1、2、5 乘以 10 的次方中，讓格數不超過 10 的最小值。 */
export function gridStep(len: number): number {
  let k = Math.floor(Math.log10(len / 10)) - 1;
  for (;;) {
    for (const m of [1, 2, 5]) {
      const s = m * Math.pow(10, k);
      if (Math.ceil(len / s - 1e-9) <= 10) return s;
    }
    k++;
  }
}

/** 14px 字的估計寬度：ASCII 約 8px、其他（中文、上標符號）約 14px。SVG 字串在 Node 也要產得出來，沒辦法實際量。 */
const labelWidth = (s: string): number => Array.from(s).reduce((w, ch) => w + (ch.charCodeAt(0) < 128 ? 8 : 14), 0);
const fmt = (n: number): string => String(Math.round(n * 100) / 100);
const tick = (v: number): string => String(Number(v.toPrecision(10)));

type Attributes = Record<string, string | number>;
/** 一個 SVG 元素；沒有給內容就是自己結束的。屬性值都是程式算的，內容要先跳脫。 */
function tag(name: string, attributes: Attributes, body?: string): string {
  const open = `<${name}${Object.entries(attributes).map(([k, v]) => ` ${k}="${v}"`).join('')}`;
  return body === undefined ? `${open}/>` : `${open}>${body}</${name}>`;
}

/** 座標換成畫布上的位置。 */
interface Scale { sx(x: number): number; sy(y: number): number }

/** 這個範圍裡的每一條格線：第幾條、在哪個值。 */
function* gridLines([from, to]: [number, number]): Generator<{ n: number; v: number }> {
  const step = gridStep(to - from);
  for (let n = Math.ceil(from / step - 1e-9); n * step <= to + 1e-9; n++) yield { n, v: n * step };
}

function gridPart({ xRange, yRange, xLabel, yLabel }: GraphSpec, { sx, sy }: Scale): string {
  const axisY = yRange[0] <= 0 && 0 <= yRange[1] ? sy(0) : PLOT.y1;
  const axisX = xRange[0] <= 0 && 0 <= xRange[1] ? sx(0) : PLOT.x0;
  const parts: string[] = [];
  const line = (kind: string, n: number, v: number, at: Attributes) =>
    tag('line', { class: `wb-grid-${kind}${n === 0 ? ' wb-axis' : ''}`, 'data-value': tick(v), ...at, ...(n === 0 ? AXIS : GRID) });
  for (const { n, v } of gridLines(xRange)) {
    const x = fmt(sx(v));
    parts.push(line('x', n, v, { x1: x, y1: PLOT.y0, x2: x, y2: PLOT.y1 }));
    parts.push(tag('text', { x, y: fmt(Math.min(axisY + 16, PLOT.y1 + 18)), 'text-anchor': 'middle', ...TICK }, tick(v)));
  }
  for (const { n, v } of gridLines(yRange)) {
    const y = fmt(sy(v));
    parts.push(line('y', n, v, { x1: PLOT.x0, y1: y, x2: PLOT.x1, y2: y }));
    const x = fmt(Math.max(axisX - 6, PLOT.x0 - 6));
    parts.push(tag('text', { x, y: fmt(sy(v) + 4), 'text-anchor': 'end', ...TICK }, tick(v)));
  }
  const words = { 'font-size': 14, fill: INK };
  if (xLabel) {
    const at = { class: 'wb-xlabel', x: PLOT.x1, y: fmt(axisY - 8), 'text-anchor': 'end' };
    parts.push(tag('text', { ...at, ...words }, escapeHtml(xLabel)));
  }
  if (yLabel) parts.push(tag('text', { class: 'wb-ylabel', x: fmt(axisX + 8), y: PLOT.y0 + 12, ...words }, escapeHtml(yLabel)));
  return tag('g', { class: 'wb-grid' }, parts.join(''));
}

/** 一條曲線的路徑。非有限值或跳太大就斷開，tan 的漸近線才不會連起來。 */
function curvePath(expr: string, { xRange: [a, b], yRange: [c, d] }: GraphSpec, { sx, sy }: Scale): string {
  const compiled = compileExpr(expr);
  if (!compiled.ok) throw new Error(compiled.error);
  const jump = 10 * (d - c);
  let path = '';
  let prev: number | null = null;
  for (let i = 0; i < SAMPLES; i++) {
    const x = a + ((b - a) * i) / (SAMPLES - 1);
    const y = compiled.fn(x);
    if (!Number.isFinite(y)) {
      prev = null;
      continue;
    }
    path += `${prev === null || Math.abs(y - prev) > jump ? 'M' : 'L'}${fmt(sx(x))} ${fmt(sy(y))}`;
    prev = y;
  }
  return path;
}

/** 圖例放右上角，墊一塊半透明白底，標籤才不會壓在曲線上看不清楚。都沒有標籤時是空字串。 */
function legendPart(curves: GraphSpec['curves']): string {
  const labels = curves.flatMap(({ color, label }) => (label ? [{ color, label }] : []));
  if (!labels.length) return '';
  const width = Math.max(...labels.map((l) => labelWidth(l.label))) + 16;
  const back = { x: PLOT.x1 - 4 - width, y: PLOT.y0 + 4, width, height: labels.length * 18 + 8, rx: 6 };
  const texts = labels.map(({ color, label }, i) => {
    const at = { x: PLOT.x1 - 12, y: PLOT.y0 + 22 + i * 18, 'text-anchor': 'end', 'font-size': 14 };
    return tag('text', { ...at, fill: CURVE_COLORS[color] }, escapeHtml(label));
  });
  const rect = tag('rect', { class: 'wb-legend-bg', ...back, fill: '#FFFFFF', 'fill-opacity': '0.85' });
  return tag('g', { class: 'wb-curve-labels' }, [rect, ...texts].join(''));
}

function pointsPart({ xRange: [a, b], yRange: [c, d], points = [] }: GraphSpec, { sx, sy }: Scale): string {
  const shown = points.filter((pt) => !(pt.x < a || pt.x > b || pt.y < c || pt.y > d));
  return tag('g', { class: 'wb-points' }, shown.map(({ x, y, hollow, label }) => {
    const dot = { class: 'wb-point', cx: fmt(sx(x)), cy: fmt(sy(y)), r: 6, fill: hollow ? '#FFFFFF' : INK, stroke: INK, 'stroke-width': 2 };
    const at = { x: fmt(sx(x) + 9), y: fmt(sy(y) - 9), 'font-size': 14, fill: INK };
    return tag('circle', dot) + (label ? tag('text', at, escapeHtml(label)) : '');
  }).join(''));
}

/** 合格的函數圖。 */
export const isGraph = (given: unknown): given is GraphSpec => !graphProblems(given).length;

/** 產生函數圖的 SVG 字串；idPrefix 讓同一頁的 clipPath id 不撞。spec 要先通過 graphProblems，不合格時會丟錯。 */
export function graphSvg(spec: GraphSpec, idPrefix: string): string {
  const [a, b] = spec.xRange;
  const [c, d] = spec.yRange;
  const scale: Scale = {
    sx: (x) => PLOT.x0 + ((x - a) / (b - a)) * (PLOT.x1 - PLOT.x0),
    sy: (y) => PLOT.y1 - ((y - c) / (d - c)) * (PLOT.y1 - PLOT.y0),
  };
  const clipId = `${idPrefix}-clip`;
  const curves = spec.curves.map((curve) => tag('path', {
    class: 'wb-curve', 'data-color': curve.color, d: curvePath(curve.expr, spec, scale), fill: 'none', stroke: CURVE_COLORS[curve.color],
    'stroke-width': 3, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', pathLength: 1,
  }));
  const area = tag('rect', { x: PLOT.x0, y: PLOT.y0, width: PLOT.x1 - PLOT.x0, height: PLOT.y1 - PLOT.y0 });
  return tag('svg', { xmlns: 'http://www.w3.org/2000/svg', viewBox: '0 0 680 380', class: 'wb-graph' }, [
    tag('defs', {}, tag('clipPath', { id: clipId }, area)),
    gridPart(spec, scale),
    tag('g', { class: 'wb-curves', 'clip-path': `url(#${clipId})` }, curves.join('')),
    legendPart(spec.curves),
    pointsPart(spec, scale),
  ].join(''));
}
