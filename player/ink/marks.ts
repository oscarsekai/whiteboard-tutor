// 標記：螢光筆與圈選。
import { matchBoard } from '../../shared/board/board.ts';
import type { BoardCommand } from '../../shared/lesson.ts';
import { SVG_NS } from '../view/svg.ts';
import type { Drawn, Item } from './item.ts';
import { ALONG_LINE, anim, handEllipse, hash, localPoint, penFollow } from './pen.ts';
import { wrapAtoms } from './text.ts';

const HL_COLORS: Record<string, string> = { yellow: 'wb-hl-yellow', green: 'wb-hl-green' };
const CIRCLE_COLORS: Record<string, string> = { blue: '#2563A8', red: '#B4472A' };
const MARKER_MS = 400;
const CIRCLE_MS = 380;

/** 在板書上標一段字；找不到那段字時 null。 */
export function drawMark(it: Item, cmd: BoardCommand, speed: number): Drawn | null {
  const found = it.root && matchBoard(it.root, cmd.words);
  const body = it.el.querySelector<HTMLElement>('.wb-board');
  if (!found || !body) return null;
  const color = String(cmd.color);
  const wrap = (className: string): HTMLElement[] => found.lines.flatMap((line) => wrapAtoms(body, line, className));
  if (cmd.with === 'marker') return marker(it.el, wrap(`wb-hl ${HL_COLORS[color] ?? HL_COLORS.yellow}`), speed);
  const seed = hash(`${cmd.on}:${cmd.words}`);
  return circle(it, wrap('wb-circ-target'), { color: CIRCLE_COLORS[color] ?? CIRCLE_COLORS.blue, seed, speed });
}

function marker(el: HTMLElement, marks: HTMLElement[], speed: number): Drawn {
  return { el, marks, animate() {
    const widths = marks.map((s) => s.getBoundingClientRect().width || 1);
    const total = widths.reduce((x, y) => x + y, 0);
    let delay = 0;
    const strokes = marks.map((s, i) => {
      const ms = (MARKER_MS * widths[i]) / total / speed;
      const stroke = anim(s, [{ backgroundSize: '0% 100%' }, { backgroundSize: '100% 100%' }], ms, delay, 'linear');
      delay += ms;
      return stroke;
    });
    // 筆尖跟著刷痕前端：照寬度比例換算到第幾段、那段的哪裡
    const pen = penFollow(el, MARKER_MS / speed, (p) => {
      let left = p * total;
      for (const [i, mark] of marks.entries()) {
        if (left <= widths[i] || i === marks.length - 1) {
          const r = mark.getBoundingClientRect();
          return localPoint(el, r.left + Math.min(r.width, left), r.bottom);
        }
        left -= widths[i];
      }
      return null;
    });
    return [...strokes, pen];
  } };
}

interface Line { x0: number; x1: number; y0: number; y1: number }
/** 被標的字可能被畫面自動折行切成好幾段：同一個視覺行的合成一個方框（畫面座標）。 */
function visualLines(marks: HTMLElement[]): Line[] {
  const lines: Line[] = [];
  const rects = marks.flatMap((t) => [...t.getClientRects()]).filter((r) => r.width > 0).sort((a, b) => a.top - b.top);
  for (const r of rects) {
    const middle = (r.top + r.bottom) / 2;
    const line = lines.find((l) => Math.abs((l.y0 + l.y1) / 2 - middle) < Math.min(l.y1 - l.y0, r.height) / 2);
    if (!line) {
      lines.push({ x0: r.left, x1: r.right, y0: r.top, y1: r.bottom });
      continue;
    }
    line.x0 = Math.min(line.x0, r.left);
    line.x1 = Math.max(line.x1, r.right);
    line.y0 = Math.min(line.y0, r.top);
    line.y1 = Math.max(line.y1, r.bottom);
  }
  return lines;
}

function circlePath(color: string): SVGPathElement {
  const path = document.createElementNS(SVG_NS, 'path');
  const look = { fill: 'none', stroke: color, 'stroke-width': '3', 'stroke-linecap': 'round', pathLength: '1' };
  for (const [name, value] of Object.entries(look)) path.setAttribute(name, value);
  return path;
}

function circle(it: Item, marks: HTMLElement[], { color, seed, speed }: { color: string; seed: number; speed: number }): Drawn {
  const { el } = it;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'wb-ann');
  el.append(svg);
  const paths: SVGPathElement[] = [];
  /** 每個視覺行各畫一個橢圓，只包住那一行被標的字。 */
  function layout(): void {
    const base = el.getBoundingClientRect();
    const k = el.offsetWidth / (base.width || 1);
    const lines = visualLines(marks);
    for (const extra of paths.splice(lines.length)) extra.remove();
    while (paths.length < lines.length) {
      const path = circlePath(color);
      svg.append(path);
      paths.push(path);
    }
    lines.forEach((l, i) => {
      const center = localPoint(el, (l.x0 + l.x1) / 2, (l.y0 + l.y1) / 2);
      // 半徑只比字多一點邊：寬度方向少於半個字，旁邊的字不會被圈進去
      paths[i].setAttribute('d', handEllipse(center, [((l.x1 - l.x0) / 2) * k + 8, ((l.y1 - l.y0) / 2) * k + 6], seed + i));
    });
  }
  it.circles.push({ layout });
  layout();
  return { el, marks, animate() {
    if (!paths.length) return [];
    // 一行一行接著畫；筆尖跟著筆劃前端繞圈
    const lines = [...paths];
    const each = CIRCLE_MS / lines.length / speed;
    const pen = penFollow(el, CIRCLE_MS / speed, (p) => {
      const i = Math.min(lines.length - 1, Math.floor(p * lines.length));
      const { x, y } = lines[i].getPointAtLength(lines[i].getTotalLength() * Math.min(1, p * lines.length - i));
      return [x, y];
    });
    return [...lines.map((path, i) => anim(path, ALONG_LINE, each, each * i, 'ease-out')), pen];
  } };
}
