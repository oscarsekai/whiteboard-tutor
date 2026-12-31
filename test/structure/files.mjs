// 結構測試要掃的檔，以及讀出一個檔引用了誰。
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { parseSync } from 'vite';

export const CODE = /\.([cm]?[jt]s|[jt]sx)$/;
/** 有 TypeScript 型別的程式檔；其他的型別寫在註解裡。 */
export const TYPED = /\.([cm]?ts|tsx)$/;

/** repo 裡的全部檔案，含還沒加進 git 的；.gitignore 排除的、已經刪掉的不算。 */
export function repoFiles(root) {
  const listed = execFileSync('git', ['-C', root, 'ls-files', '-z', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' });
  return [...new Set(listed.split('\0'))].filter((f) => f && fs.existsSync(path.join(root, f))).sort();
}

/** 走過語法樹的每一個節點；parent 是包著它的節點。 */
export function walk(node, visit, parent = null) {
  if (!node || typeof node !== 'object') return;
  const isNode = typeof node.type === 'string';
  if (isNode) visit(node, parent);
  for (const value of Object.values(node)) walk(value, visit, isNode ? node : parent);
}

/** 解析一個程式檔；語法不對就丟錯，不能當成沒有違規。 */
export function parse(file, code) {
  const { program, comments, errors } = parseSync(file, code);
  if (errors.length) throw new Error(`${file} 讀不懂：${errors[0].message}`);
  return { program, comments };
}

const textOf = (n) => {
  if (n?.type === 'Literal' && typeof n.value === 'string') return n.value;
  return n?.type === 'TemplateLiteral' && !n.expressions.length ? n.quasis[0].value.cooked : null;
};
/** 每一個名字都只拿型別：import type …，或大括號裡每個都寫 type。 */
const onlyTypes = (n) => [n.importKind, n.exportKind].includes('type')
  || (n.specifiers?.length > 0 && n.specifiers.every((s) => [s.importKind, s.exportKind].includes('type')));
const isImportMetaUrl = (n) => n?.type === 'MemberExpression' && n.object.type === 'MetaProperty' && n.property.name === 'url';

/** import.meta.glob('…')：一次引用很多個檔，看不出是誰。 */
const isGlob = ({ callee }) => callee.object?.type === 'MetaProperty'
  && /^glob/.test(callee.property.name ?? textOf(callee.property) ?? '');

const isCreateRequire = (n) => n?.type === 'CallExpression' && (n.callee.name ?? n.callee.property?.name) === 'createRequire';

/** 這個節點引用了誰：{ to, typeOnly }；不是引用就 null。to 是 null 代表寫成算出來的，看不出是誰。requires 是當 require 用的名字。 */
function importOf(n, requires) {
  if (['ImportDeclaration', 'ExportNamedDeclaration', 'ExportAllDeclaration'].includes(n.type)) {
    return n.source ? { to: textOf(n.source), typeOnly: onlyTypes(n) } : null;
  }
  if (n.type === 'ImportExpression') return { to: textOf(n.source), typeOnly: false };
  if (n.type === 'TSImportType') return { to: textOf(n.source ?? n.argument?.literal ?? n.argument), typeOnly: true };
  if (n.type === 'TSExternalModuleReference') return { to: textOf(n.expression), typeOnly: false };
  if (n.type === 'CallExpression') {
    if (isGlob(n)) return { to: null, typeOnly: false };
    const used = n.callee.type === 'MemberExpression' ? n.callee.object : n.callee;
    const loads = requires.has(used.name) || isCreateRequire(used) || n.callee.property?.name === 'getBuiltinModule';
    return loads ? { to: textOf(n.arguments[0]), typeOnly: false } : null;
  }
  // new URL('./worker.ts', import.meta.url)：交給 Worker 執行的檔也是引用
  if (n.type === 'NewExpression' && n.callee.name === 'URL' && isImportMetaUrl(n.arguments[1])) {
    return { to: textOf(n.arguments[0]), typeOnly: false };
  }
  return null;
}

/** 一個程式檔裡的全部引用。 */
export function importsOf(program) {
  const found = [];
  const requires = new Set(['require']);
  walk(program, (n) => { if (n.type === 'VariableDeclarator' && isCreateRequire(n.init)) requires.add(n.id.name); });
  walk(program, (n) => {
    const got = importOf(n, requires);
    if (got) found.push(got);
  });
  return found;
}

/** 樣式檔裡的 @import。 */
export const cssImports = (code) => [...code.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/@import\s+(?:url\(\s*)?['"]?([^'")\s;]+)/g)]
  .map((m) => ({ to: m[1], typeOnly: false }));

const LINKED_PACKAGE = /<(?:link|script)\b[^>]*?\b(?:href|src)\s*=\s*["']?[^"'\s>]*node_modules\/([^"'\s>]+)/g;
/** 網頁範本裡用 <link>、<script> 直接拿的套件。 */
export const htmlPackages = (code) => [...code.matchAll(LINKED_PACKAGE)].map((m) => ({ to: m[1], typeOnly: false }));

const ALIASES = [['@shared/', 'shared/'], ['@player/', 'player/'], ['@/', 'web/src/']];

/** 引用的對象：{ file } 是專案裡的檔，{ pkg } 是套件或 Node 內建模組。 */
export function resolveImport(from, to) {
  if (to.startsWith('.')) return { file: path.posix.join(path.posix.dirname(from), to) };
  const alias = from.startsWith('web/') && ALIASES.find(([start]) => to.startsWith(start));
  return alias ? { file: path.posix.normalize(alias[1] + to.slice(alias[0].length)) } : { pkg: to };
}
