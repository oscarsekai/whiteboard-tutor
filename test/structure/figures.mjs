// 圖的規則：檢查與畫法兩邊的種類、順序都要一樣；一種圖不能自己把 HTML、SVG 或框放上白板。
import { walk } from './files.mjs';

const SIDES = [{ dir: 'shared/board/figures', name: '檢查' }, { dir: 'player/figures', name: '畫法' }];
const TABLE = 'FIGURES';
/** 會繞過共用清理與隔離框的寫法。 */
const OWN_MARKUP = ['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'setHTMLUnsafe', 'createContextualFragment', 'srcdoc', 'DOMParser',
  'createElementNS', 'sanitizeSvg', 'iframe'];

/** 對照表裡的種類，照順序；找不到那張表就 null。 */
function kindsInTable(program) {
  let table = null;
  walk(program, (n) => { if (n.type === 'VariableDeclarator' && n.id.name === TABLE) table = n.init; });
  while (['TSAsExpression', 'TSSatisfiesExpression'].includes(table?.type)) table = table.expression;
  return table?.type === 'ObjectExpression' ? table.properties.map((p) => p.key?.name ?? p.key?.value ?? '？') : null;
}

function sideOf({ dir, name }, files) {
  const own = files.filter((f) => f.file.startsWith(`${dir}/`));
  const folders = own.map((f) => f.file.slice(dir.length + 1).split('/')).filter(([kind, inside]) => inside && kind !== 'common')
    .map(([kind]) => kind);
  const index = own.find((f) => f.file === `${dir}/index.ts`);
  return { name, file: `${dir}/index.ts`, folders: [...new Set(folders)], table: index ? kindsInTable(index.program) : null };
}

/** 兩邊的種類對不對得起來；兩邊都沒有圖就不查。 */
export function figureTableProblems(files) {
  const sides = SIDES.map((side) => sideOf(side, files));
  if (!sides.some((s) => s.folders.length || s.table)) return [];
  const [checks, drawings] = sides;
  const found = [];
  const add = (side, detail) => found.push({ rule: '圖', file: side.file, detail });
  for (const side of sides) {
    if (!side.table) add(side, `找不到對照表 ${TABLE}`);
    for (const kind of side.folders) if (side.table && !side.table.includes(kind)) add(side, `資料夾 ${kind} 沒有寫進對照表`);
    for (const kind of side.table ?? []) if (!side.folders.includes(kind)) add(side, `對照表的 ${kind} 沒有自己的資料夾`);
  }
  if (!checks.table || !drawings.table) return found;
  for (const [has, lacks] of [[checks, drawings], [drawings, checks]]) {
    for (const kind of has.table) if (!lacks.table.includes(kind)) add(lacks, `${kind} 只有${has.name}，沒有${lacks.name}`);
  }
  const [a, b] = [[checks, drawings], [drawings, checks]].map(([x, y]) => x.table.filter((k) => y.table.includes(k)));
  const at = a.findIndex((kind, i) => kind !== b[i]);
  if (at >= 0) add(drawings, `兩張對照表的順序不同：第 ${at + 1} 個，檢查是 ${a[at]}，畫法是 ${b[at]}`);
  return found;
}

/** 一種圖的畫法自己放 HTML、SVG 或框。 */
export function ownMarkupProblems(file, program) {
  if (!/^player\/figures\/[^/]+\/.+\.ts$/.test(file)) return [];
  const found = new Set();
  walk(program, (n) => {
    const name = n.type === 'Identifier' ? n.name : n.type === 'Literal' && n.value;
    if (OWN_MARKUP.includes(name)) found.add(name);
  });
  return [...found].map((name) => ({ rule: '圖', file, detail: `不能自己放 HTML 或 SVG（${name}）：用 tools.ts 或 view/frame` }));
}
