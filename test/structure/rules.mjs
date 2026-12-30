// 結構規則：大小、誰能引用誰、課程資料夾只有課程庫能碰、不用 any。找到的每一處違規是 { rule, file, detail }。
import fs from 'node:fs';
import path from 'node:path';
import { CODE, cssImports, importsOf, parse, repoFiles, resolveImport, walk } from './files.mjs';
import { areaOf, kindOf, MAY_IMPORT, packageProblem } from './tables.mjs';

const MAX_LINES = 300;
const MAX_CHARS = 140;

/** 課程資料夾裡的檔名。assets、materials 兩個資料夾跟網址用同一個字，分不出來，不查。 */
const LESSON_FILES = [
  'lesson.json', 'blueprint.md', 'events.jsonl', 'commands.jsonl', 'server.json',
  'review.html', 'assets.json', 'home.json', 'deleted.json', '.lock',
];
const LESSON_FILE = new RegExp(`^(\\S*/)?(${LESSON_FILES.join('|').replaceAll('.', '\\.')})$`);
/** 拿寫入鎖的函式、課程庫的檔名表。 */
const WRITE_LOCKS = ['withLock', 'withLockSync', 'withTerminalLock'];
const FILE_NAMES = 'FILES';
/** 首頁啟動時的登記不是課程資料夾，用同一種鎖。 */
const LOCK_EXCEPTION = 'server/home/claim.ts';

const TURNED_OFF = /@ts-(ignore|nocheck|expect-error)\b|\b(eslint|oxlint|biome)-(disable|ignore)\b/;
/** 還是 JavaScript 的檔，型別寫在註解裡。 */
const ANY_IN_COMMENT = /@(type|param|returns?|typedef|property)\b[^\n]*\{[^}\n]*\bany\b/;

function sizeProblems(file, code) {
  const lines = code.replace(/\r?\n$/, '').split(/\r?\n/);
  const long = lines.flatMap((l, i) => ([...l].length > MAX_CHARS ? [{ rule: '太長的行', file, detail: `第 ${i + 1} 行 ${[...l].length} 字元` }]
    : []));
  return [...(lines.length > MAX_LINES ? [{ rule: '太長的檔', file, detail: `${lines.length} 行` }] : []), ...long];
}

/** 引用一種圖或一家 AI：不能引用另一種，外面只能透過對照表（那個資料夾的 index）。 */
function kindProblem(file, target, typeOnly) {
  const to = kindOf(target);
  if (!to?.kind) return null;
  const from = kindOf(file);
  if (from?.name !== to.name || (from.dir === to.dir && !from.kind && !from.isTable)) return `${to.name}只能透過對照表用`;
  if (!from.kind) return from.dir === to.dir ? null : `${to.name}只能透過對照表用`;
  if (from.kind !== to.kind) return `一種${to.name}不能引用另一種`;
  if (from.dir === to.dir) return null;
  return from.dir === 'player/figures' && typeOnly ? null : '畫法只能引用檢查資料夾裡的型別';
}

function importProblem(file, { to, typeOnly }, installed) {
  if (to === null) return '引用的對象是算出來的，看不出是誰';
  const target = resolveImport(file, to);
  if (target.pkg) return packageProblem(file, target.pkg, installed);
  const [from, area] = [areaOf(file), areaOf(target.file)];
  if (from !== area && !MAY_IMPORT[from].includes(area)) return `${from} 不能引用 ${area ?? '這裡'}`;
  if (file.startsWith('server/teacher/sources/') && target.file.startsWith('server/teacher/lock')) return '一家 AI 不能碰檔案鎖';
  if (['web', 'player'].includes(from) && target.file.startsWith('shared/schemas') && !typeOnly) return `${from} 只能從 shared/schemas 拿型別`;
  return kindProblem(file, target.file, typeOnly);
}

function importProblems(file, imports, installed) {
  if (!MAY_IMPORT[areaOf(file)]) return [{ rule: '引用', file, detail: `${areaOf(file)} 不在引用表裡` }];
  return imports.flatMap((i) => {
    const why = importProblem(file, i, installed);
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
    if (typeof text === 'string' && LESSON_FILE.test(text)) add(`寫出檔名 ${text}`);
    if (n.type !== 'Identifier') return;
    if (n.name === FILE_NAMES) add(`用了檔名表 ${n.name}`);
    if (WRITE_LOCKS.includes(n.name) && file !== LOCK_EXCEPTION && !file.startsWith('server/files/')) add(`拿寫入鎖 ${n.name}`);
  });
  return found;
}

function anyProblems(file, program, comments) {
  if (!/^(server|shared|player|bin)\//.test(file)) return [];
  const found = comments.filter((c) => TURNED_OFF.test(c.value)).map((c) => `關掉檢查：${c.value.trim().slice(0, 60)}`);
  if (!/\.tsx?$/.test(file)) found.push(...comments.filter((c) => ANY_IN_COMMENT.test(c.value)).map(() => '註解裡的型別用了 any'));
  walk(program, (n) => { if (n.type === 'TSAnyKeyword') found.push('用了 any'); });
  return found.map((detail) => ({ rule: '型別檢查', file, detail }));
}

/** 掃一個專案資料夾，回傳全部違規。 */
export function problemsIn(root) {
  const { dependencies = {} } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  return repoFiles(root).filter((f) => CODE.test(f) || f.endsWith('.css')).flatMap((file) => {
    const code = fs.readFileSync(path.join(root, file), 'utf8');
    const size = sizeProblems(file, code);
    if (!areaOf(file)) return size;
    if (file.endsWith('.css')) return [...size, ...importProblems(file, cssImports(code), Object.keys(dependencies))];
    const { program, comments } = parse(file, code);
    const imports = importProblems(file, importsOf(program), Object.keys(dependencies));
    return [...size, ...imports, ...lessonProblems(file, program), ...anyProblems(file, program, comments)];
  });
}

/** 整理成清單的樣子：太長的檔記行數、太長的行記幾行，其他的記每一種幾處。行號會跟著別的改動跑，不記。 */
export function summarize(problems) {
  const out = {};
  for (const { rule, file, detail } of problems) {
    const files = (out[rule] ??= {});
    if (rule === '太長的檔') files[file] = Number.parseInt(detail, 10);
    else if (rule === '太長的行') files[file] = (files[file] ?? 0) + 1;
    else (files[file] ??= {})[detail] = (files[file][detail] ?? 0) + 1;
  }
  return out;
}

/** 攤平成「規則、檔案、哪一種」對到數字。 */
const flat = (summary) => new Map(Object.entries(summary).flatMap(([rule, files]) => Object.entries(files).flatMap(([file, v]) => {
  const key = `${rule}\t${file}`;
  return typeof v === 'number' ? [[key, v]] : Object.entries(v).map(([detail, n]) => [`${key}\t${detail}`, n]);
})));

/** 跟清單比：more 是新的或變多的違規，less 是清單上寫著、現在已經變少的。 */
export function compareKnown(problems, known) {
  const [now, old] = [flat(summarize(problems)), flat(known)];
  const more = problems.filter((p) => ['', `\t${p.detail}`].some((d) => {
    const key = `${p.rule}\t${p.file}${d}`;
    return now.has(key) && now.get(key) > (old.get(key) ?? 0);
  })).map((p) => `${p.file}：${p.detail}（${p.rule}）`);
  return { more, less: [...old].filter(([key, n]) => (now.get(key) ?? 0) < n).map(([key]) => key.replaceAll('\t', '：')) };
}
