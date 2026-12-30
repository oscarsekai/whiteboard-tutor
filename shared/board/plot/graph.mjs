// 函數圖：規格驗證與 SVG 排版。播放器依函數式算點畫出，不靠手寫座標。
// 只有純函式：沒有副作用。播放器打包時拿掉 import，改由排在前面的 expr.mjs 與 rules.mjs 提供。
import { compileExpr } from './expr.mjs';
import { escapeHtml } from '../../rules.mjs';

export const CURVE_COLORS = { blue: '#2563A8', red: '#B4472A', green: '#3B7D4F' };
const INK = '#2A3140';
const PLOT = { x0: 56, x1: 656, y0: 20, y1: 340 };
const SAMPLES = 401;

const isRange = (r) => Array.isArray(r) && r.length === 2 && r.every((v) => typeof v === 'number' && Number.isFinite(v));
const optString = (v) => v === undefined || typeof v === 'string';

/** 回傳問題清單；空陣列代表合格。不丟錯。 */
export function graphProblems(spec) {
  const p = [];
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) return ['as 是 plot 時要帶 plot 物件（座標範圍與曲線）'];
  for (const key of ['xRange', 'yRange']) {
    if (!isRange(spec[key])) p.push(`plot.${key} 要是兩個數字 [小, 大]`);
    else if (!(spec[key][0] < spec[key][1])) p.push(`plot.${key} 要由小到大：${JSON.stringify(spec[key])}`);
  }
  if (!optString(spec.xLabel) || !optString(spec.yLabel)) p.push('plot.xLabel、yLabel 要是字串');
  if (!Array.isArray(spec.curves) || spec.curves.length === 0) p.push('plot.curves 至少要有一條曲線');
  else spec.curves.forEach((c, i) => {
    if (!c || typeof c !== 'object') return p.push(`curves[${i}] 要是物件`);
    const r = compileExpr(c.expr);
    if (!r.ok) p.push(`curves[${i}].expr「${c.expr}」：${r.error}`);
    if (!Object.hasOwn(CURVE_COLORS, c.color)) p.push(`curves[${i}].color 只能是 blue、red、green`);
    if (!optString(c.label)) p.push(`curves[${i}].label 要是字串`);
  });
  if (spec.points !== undefined) {
    if (!Array.isArray(spec.points)) p.push('plot.points 要是陣列');
    else spec.points.forEach((pt, i) => {
      if (!pt || typeof pt.x !== 'number' || typeof pt.y !== 'number' || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) p.push(`points[${i}] 要有數字 x、y`);
      else if (!optString(pt.label) || (pt.hollow !== undefined && typeof pt.hollow !== 'boolean')) p.push(`points[${i}] 的 label 要是字串、hollow 要是布林值`);
    });
  }
  return p;
}

/** 格線間距：1、2、5 乘以 10 的次方中，讓格數不超過 10 的最小值。 */
export function gridStep(len) {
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
const labelWidth = (s) => Array.from(s).reduce((w, ch) => w + (ch.charCodeAt(0) < 128 ? 8 : 14), 0);
const fmt = (n) => String(Math.round(n * 100) / 100);
const tick = (v) => String(Number(v.toPrecision(10)));

/** 產生函數圖的 SVG 字串；idPrefix 讓同一頁的 clipPath id 不撞。spec 要先通過 graphProblems，不合格時會丟錯。 */
export function graphSvg(spec, idPrefix) {
  const [a, b] = spec.xRange;
  const [c, d] = spec.yRange;
  const sx = (x) => PLOT.x0 + ((x - a) / (b - a)) * (PLOT.x1 - PLOT.x0);
  const sy = (y) => PLOT.y1 - ((y - c) / (d - c)) * (PLOT.y1 - PLOT.y0);
  const clipId = `${idPrefix}-clip`;
  const parts = [];
  const xs = gridStep(b - a);
  const ys = gridStep(d - c);
  const axisY = c <= 0 && 0 <= d ? sy(0) : PLOT.y1;
  const axisX = a <= 0 && 0 <= b ? sx(0) : PLOT.x0;
  parts.push('<g class="wb-grid">');
  for (let n = Math.ceil(a / xs - 1e-9); n * xs <= b + 1e-9; n++) {
    const v = n * xs;
    const X = fmt(sx(v));
    const axis = n === 0;
    parts.push(`<line class="wb-grid-x${axis ? ' wb-axis' : ''}" data-value="${tick(v)}" x1="${X}" y1="${PLOT.y0}" x2="${X}" y2="${PLOT.y1}" stroke="${axis ? '#8A93A6' : '#E9E9E9'}" stroke-width="${axis ? 1.6 : 1}"/>`);
    parts.push(`<text x="${X}" y="${fmt(Math.min(axisY + 16, PLOT.y1 + 18))}" text-anchor="middle" font-size="12" fill="#6B7280">${tick(v)}</text>`);
  }
  for (let n = Math.ceil(c / ys - 1e-9); n * ys <= d + 1e-9; n++) {
    const v = n * ys;
    const Y = fmt(sy(v));
    const axis = n === 0;
    parts.push(`<line class="wb-grid-y${axis ? ' wb-axis' : ''}" data-value="${tick(v)}" x1="${PLOT.x0}" y1="${Y}" x2="${PLOT.x1}" y2="${Y}" stroke="${axis ? '#8A93A6' : '#E9E9E9'}" stroke-width="${axis ? 1.6 : 1}"/>`);
    parts.push(`<text x="${fmt(Math.max(axisX - 6, PLOT.x0 - 6))}" y="${fmt(sy(v) + 4)}" text-anchor="end" font-size="12" fill="#6B7280">${tick(v)}</text>`);
  }
  if (spec.xLabel) parts.push(`<text class="wb-xlabel" x="${PLOT.x1}" y="${fmt(axisY - 8)}" text-anchor="end" font-size="14" fill="${INK}">${escapeHtml(spec.xLabel)}</text>`);
  if (spec.yLabel) parts.push(`<text class="wb-ylabel" x="${fmt(axisX + 8)}" y="${PLOT.y0 + 12}" font-size="14" fill="${INK}">${escapeHtml(spec.yLabel)}</text>`);
  parts.push('</g>');

  parts.push(`<g class="wb-curves" clip-path="url(#${clipId})">`);
  const jump = 10 * (d - c);
  for (const curve of spec.curves) {
    const { fn } = compileExpr(curve.expr);
    let path = '';
    let prev = null;
    for (let i = 0; i < SAMPLES; i++) {
      const x = a + ((b - a) * i) / (SAMPLES - 1);
      const y = fn(x);
      if (!Number.isFinite(y)) {
        prev = null;
        continue;
      }
      // 非有限值或跳太大就斷開，tan 的漸近線才不會連起來
      const cmd = prev === null || Math.abs(y - prev) > jump ? 'M' : 'L';
      path += `${cmd}${fmt(sx(x))} ${fmt(sy(y))}`;
      prev = y;
    }
    const color = CURVE_COLORS[curve.color];
    parts.push(`<path class="wb-curve" data-color="${curve.color}" d="${path}" fill="none" stroke="${color}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" pathLength="1"/>`);
  }
  parts.push('</g>');
  const labels = spec.curves.filter((cv) => cv.label);
  if (labels.length) {
    // 圖例放右上角，墊一塊半透明白底，標籤才不會壓在曲線上看不清楚
    const width = Math.max(...labels.map((cv) => labelWidth(cv.label))) + 16;
    parts.push('<g class="wb-curve-labels">');
    parts.push(`<rect class="wb-legend-bg" x="${PLOT.x1 - 4 - width}" y="${PLOT.y0 + 4}" width="${width}" height="${labels.length * 18 + 8}" rx="6" fill="#FFFFFF" fill-opacity="0.85"/>`);
    labels.forEach((cv, i) => parts.push(`<text x="${PLOT.x1 - 12}" y="${PLOT.y0 + 22 + i * 18}" text-anchor="end" font-size="14" fill="${CURVE_COLORS[cv.color]}">${escapeHtml(cv.label)}</text>`));
    parts.push('</g>');
  }
  parts.push('<g class="wb-points">');
  for (const pt of spec.points ?? []) {
    if (pt.x < a || pt.x > b || pt.y < c || pt.y > d) continue;
    const X = fmt(sx(pt.x));
    const Y = fmt(sy(pt.y));
    parts.push(`<circle class="wb-point" cx="${X}" cy="${Y}" r="6" fill="${pt.hollow ? '#FFFFFF' : INK}" stroke="${INK}" stroke-width="2"/>`);
    if (pt.label) parts.push(`<text x="${fmt(sx(pt.x) + 9)}" y="${fmt(sy(pt.y) - 9)}" font-size="14" fill="${INK}">${escapeHtml(pt.label)}</text>`);
  }
  parts.push('</g>');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 680 380" class="wb-graph"><defs><clipPath id="${clipId}"><rect x="${PLOT.x0}" y="${PLOT.y0}" width="${PLOT.x1 - PLOT.x0}" height="${PLOT.y1 - PLOT.y0}"/></clipPath></defs>${parts.join('')}</svg>`;
}
