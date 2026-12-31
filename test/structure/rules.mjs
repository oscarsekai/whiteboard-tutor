// 結構規則：大小、檔案類型、誰能引用誰、課程資料夾只有課程庫能碰、不用 any、圖的兩邊要對得起來。找到的每一處違規是 { rule, file, detail }。
import fs from 'node:fs';
import path from 'node:path';
import { figureTableProblems, ownMarkupProblems } from './figures.mjs';
import { CODE, cssImports, htmlPackages, importsOf, parse, repoFiles, resolveImport, TYPED, walk } from './files.mjs';
import { areaOf, kindOf, MAY_IMPORT, packageProblem } from './tables.mjs';

const MAX_LINES = 300;
const MAX_CHARS = 140;

/** 課程資料夾裡的檔名。assets、materials 兩個資料夾跟網址用同一個字，分不出來，不查。 */
const LESSON_FILES = [
  'lesson.json', 'blueprint.md', 'events.jsonl', 'commands.jsonl', 'server.json',
  'review.html', 'assets.json', 'home.json', 'deleted.json', '.lock', 'meta.json', 'text.txt',
];
const LESSON_FILE = new RegExp(`^(\\S*/)?(${LESSON_FILES.join('|').replaceAll('.', '\\.')})$`);
/** 拿寫入鎖、不經過鎖就能寫的函式，和課程庫的檔名表。 */
const WRITE_LOCKS = ['withLock', 'withLockSync', 'writerFor'];
const FILE_NAMES = 'FILES';
/** 首頁啟動時的登記不是課程資料夾，用同一種鎖。 */
const LOCK_EXCEPTION = 'server/home/claim.ts';
/** 寫入鎖自己的檔名，只有這一個檔能寫。 */
const LOCK_FILE = { file: 'server/files/lock.ts', name: '.lock' };
const SOURCES = 'server/teacher/sources/';
const LOCK = 'server/teacher/lock';

const TURNED_OFF = /@ts-(ignore|nocheck|expect-error)\b|\b(eslint|oxlint|biome)-(disable|ignore)\b/;
/** 還是 JavaScript 的檔，型別寫在註解的大括號裡，可能有好幾層、跨好幾行。 */
function anyInComment(text) {
  return [...text.matchAll(/@(?:type|param|returns?|typedef|property)\s*\{/g)].some((m) => {
    const from = m.index + m[0].length;
    let depth = 1;
    let end = from;
    for (; end < text.length && depth; end += 1) depth += { '{': 1, '}': -1 }[text[end]] ?? 0;
    return /\bany\b/.test(text.slice(from, end));
  });
}

function sizeProblems(file, code) {
  const lines = code.replace(/\r?\n$/, '').split(/\r?\n/);
  const long = lines.flatMap((l, i) => ([...l].length > MAX_CHARS ? [{ rule: '太長的行', file, detail: `第 ${i + 1} 行 ${[...l].length} 字元` }]
    : []));
  return [...(lines.length > MAX_LINES ? [{ rule: '太長的檔', file, detail: `${lines.length} 行` }] : []), ...long];
}

/** 程式一律是 TypeScript；bin 這兩個檔的名字與格式有人在外面認，原因見 docs/adr/0002-folders-and-seams.md。 */
const SCRIPTS = ['bin/home.cjs', 'bin/whiteboard.mjs'];
const KINDS = { server: /\.(ts|css|html)$/, shared: /\.ts$/, player: /(\.(ts|css|html)|^player\/tsconfig\.json)$/, bin: /\.ts$/ };
function fileKindProblems(file) {
  const [top] = file.split('/');
  if (top === 'lib' && !CODE.test(file)) return [{ rule: '檔案類型', file, detail: '後端放在 server/，沒有 lib/' }];
  if (!KINDS[top] || KINDS[top].test(file) || SCRIPTS.includes(file)) return [];
  return [{ rule: '檔案類型', file, detail: `${top} 不能放 ${path.extname(file) || '這種檔'}` }];
}

/** 引用一種圖或一家 AI：不能引用另一種，外面只能透過對照表（那個資料夾的 index）。 */
function kindProblem(file, target, typeOnly) {
  const [from, to] = [kindOf(file), kindOf(target)];
  if (to?.isTable && from?.name === to.name && !from.isTable) return `從對照表會繞到另一種${to.name}`;
  if (!to?.kind) return null;
  if (from?.name !== to.name || (from.dir === to.dir && !from.kind && !from.isTable)) return `${to.name}只能透過對照表用`;
  if (!from.kind) return from.dir === to.dir ? null : `${to.name}只能透過對照表用`;
  if (from.kind !== to.kind) return `一種${to.name}不能引用另一種`;
  if (from.dir === to.dir) return null;
  return from.dir === 'player/figures' && typeOnly ? null : '畫法只能引用檢查資料夾裡的型別';
}

/** startsPrograms(檔)：這個檔或它引用的檔會不會啟動程式、碰檔案鎖。 */
function importProblem(file, { to, typeOnly }, { installed, startsPrograms }) {
  if (to === null) return '引用的對象是算出來的，看不出是誰';
  const target = resolveImport(file, to);
  if (target.pkg) return packageProblem(file, target.pkg, installed);
  const [from, area] = [areaOf(file), areaOf(target.file)];
  if (from !== area && !MAY_IMPORT[from].includes(area)) return `${from} 不能引用 ${area ?? '這裡'}`;
  if (file.startsWith(SOURCES)) {
    if (target.file.startsWith(LOCK)) return '一家 AI 不能碰檔案鎖';
    if (!typeOnly && !target.file.startsWith(SOURCES) && startsPrograms(target.file)) return '一家 AI 不能引用會啟動程式或碰檔案鎖的檔';
  }
  if (['web', 'player'].includes(from) && target.file.startsWith('shared/schemas') && !typeOnly) return `${from} 只能從 shared/schemas 拿型別`;
  return kindProblem(file, target.file, typeOnly);
}

function importProblems(file, imports, context) {
  if (!MAY_IMPORT[areaOf(file)]) return [{ rule: '引用', file, detail: `${areaOf(file)} 不在引用表裡` }];
  return imports.flatMap((i) => {
    const why = importProblem(file, i, context);
    return why ? [{ rule: '引用', file, detail: `${i.to ?? '？'}：${why}` }] : [];
  });
}

/** 課程資料夾只有課程庫能碰：別處不寫檔名、不拿檔名表、不拿寫入鎖。 */
function lessonProblems(file, program) {
  if (!/^(server|bin)\//.test(file) || file.startsWith('server/library/')) return [];
  const found = [];
  const add = (detail) => found.push({ rule: '課程資料夾', file, detail });
  walk(program, (n) => {
    // 樣板字串裡算出來的那幾段當成一個字
    const text = n.type === 'TemplateLiteral' ? n.quasis.map((q) => q.value.cooked).join('x') : n.type === 'Literal' && n.value;
    const ownLock = file === LOCK_FILE.file && text === LOCK_FILE.name;
    if (typeof text === 'string' && LESSON_FILE.test(text) && !ownLock) add(`寫出檔名 ${text}`);
    if (n.type !== 'Identifier') return;
    if (n.name === FILE_NAMES) add(`用了檔名表 ${n.name}`);
    if (WRITE_LOCKS.includes(n.name) && file !== LOCK_EXCEPTION && !file.startsWith('server/files/')) add(`拿寫入鎖 ${n.name}`);
  });
  return found;
}

function anyProblems(file, program, comments) {
  if (!/^(server|shared|player|bin)\//.test(file)) return [];
  const found = comments.filter((c) => TURNED_OFF.test(c.value)).map((c) => `關掉檢查：${c.value.trim().slice(0, 60)}`);
  if (!TYPED.test(file)) found.push(...comments.filter((c) => anyInComment(c.value)).map(() => '註解裡的型別用了 any'));
  walk(program, (n) => { if (n.type === 'TSAnyKeyword') found.push('用了 any'); });
  return found.map((detail) => ({ rule: '型別檢查', file, detail }));
}

/** 沿著引用往下找，有沒有啟動程式或檔案鎖。只拿型別的不算。 */
function programStarter(importsByFile) {
  const reaches = (file, seen) => {
    if (seen.has(file)) return false;
    seen.add(file);
    return file.startsWith(LOCK) || (importsByFile.get(file) ?? []).some(({ to, typeOnly }) => {
      if (typeOnly || to === null) return false;
      const target = resolveImport(file, to);
      return target.pkg ? /^(node:)?child_process$/.test(target.pkg) : reaches(target.file, seen);
    });
  };
  return (file) => reaches(file, new Set());
}

/** 掃一個專案資料夾，回傳全部違規。 */
export function problemsIn(root) {
  const { dependencies = {} } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const all = repoFiles(root);
  const files = all.filter((f) => CODE.test(f) || f.endsWith('.css')).map((file) => {
    const code = fs.readFileSync(path.join(root, file), 'utf8');
    if (!areaOf(file)) return { file, code };
    return file.endsWith('.css') ? { file, code, imports: cssImports(code) } : { file, code, ...parse(file, code) };
  }).map((f) => (f.program ? { ...f, imports: importsOf(f.program) } : f));
  const context = {
    installed: Object.keys(dependencies),
    startsPrograms: programStarter(new Map(files.map((f) => [f.file, f.imports]))),
  };
  const inTree = [...all.flatMap(fileKindProblems), ...figureTableProblems(files)];
  const pages = all.filter((f) => f.endsWith('.html') && areaOf(f)).flatMap((file) =>
    importProblems(file, htmlPackages(fs.readFileSync(path.join(root, file), 'utf8')), context));
  return [...inTree, ...pages, ...files.flatMap(({ file, code, imports, program, comments }) => [
    ...sizeProblems(file, code),
    ...(imports ? importProblems(file, imports, context) : []),
    ...(program ? [...lessonProblems(file, program), ...anyProblems(file, program, comments), ...ownMarkupProblems(file, program)] : []),
  ])];
}
