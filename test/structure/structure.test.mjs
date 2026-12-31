// 結構規則：每檔多長、誰能引用誰、課程資料夾只有課程庫能碰、不用 any。
// 還沒改好的列在 known-problems.json，只能變少；檔案搬家時手動改檔名。改好後重存：
//   WHITEBOARD_TUTOR_SAVE_BASELINE=1 node --test test/structure/structure.test.mjs
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { skillDir, tempDir } from '../helpers.mjs';
import { compareKnown, problemsIn, summarize } from './rules.mjs';

const knownFile = path.join(skillDir, 'test', 'structure', 'known-problems.json');

/** 一個新的小專案，只有這些檔；都還沒加進 git。 */
function project(files) {
  const root = tempDir();
  execFileSync('git', ['init', '-q', root]);
  const dependencies = { hono: '1', zod: '1', ai: '1', '@ai-sdk/openai': '1', react: '1', katex: '1' };
  for (const [file, code] of Object.entries({ 'package.json': JSON.stringify({ dependencies }), ...files })) {
    fs.mkdirSync(path.join(root, path.dirname(file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), code);
  }
  return root;
}
/** 一次放很多個檔，每個檔各自有哪些違規。 */
function found(cases) {
  const problems = problemsIn(project(Object.fromEntries(cases)));
  return Object.fromEntries(cases.map(([file]) => [file, problems.filter((p) => p.file === file).map((p) => p.detail)]));
}
const assertCaught = (cases) => {
  const got = found(cases);
  for (const [file, code, reason] of cases) {
    assert.equal(got[file].length, 1, `${file} 要剛好一處：${code}\n${got[file].join('\n')}`);
    assert.match(got[file][0], reason, file);
  }
};
const assertFine = (cases) => assert.deepEqual(Object.entries(found(cases)).filter(([, p]) => p.length), []);

test('專案裡沒有新的結構違規；清單上改好的要拿掉', () => {
  const problems = problemsIn(skillDir);
  const { more, less } = compareKnown(problems, JSON.parse(fs.readFileSync(knownFile, 'utf8')));
  // 重存也一樣先檢查，新的違規不會被收進清單
  assert.deepEqual(more, [], '這些檔多了違規，或比清單上的更長');
  if (process.env.WHITEBOARD_TUTOR_SAVE_BASELINE) {
    fs.writeFileSync(knownFile, `${JSON.stringify(summarize(problems), null, 1)}\n`);
    return;
  }
  assert.deepEqual(less, [], '這些已經變少了，重存 known-problems.json（指令在這個檔開頭）');
});

test('清單只能變少：多一處、換成另一種、變長都算新的；變少要更新清單', () => {
  const at = (rule, file, detail) => ({ rule, file, detail, lines: Number.parseInt(detail, 10) });
  const old = [at('太長的檔', 'a.js', '310 行'), at('太長的行', 'a.js', '第 3 行 150 字元'), at('引用', 'b.ts', 'x：不行')];
  const compare = (now) => compareKnown(now, summarize(old));
  assert.deepEqual(compare(old), { more: [], less: [] });
  assert.deepEqual(compare([...old.slice(1), at('太長的檔', 'a.js', '311 行')]).more, ['a.js：311 行（太長的檔）']);
  assert.equal(compare([...old, at('太長的行', 'a.js', '第 9 行 141 字元')]).more.length, 2);
  assert.deepEqual(compare([...old, at('引用', 'b.ts', 'x：不行')]).more.length, 2);
  const swapped = compare([...old.slice(0, 2), at('引用', 'b.ts', 'y：不行')]);
  assert.deepEqual(swapped, { more: ['b.ts：y：不行（引用）'], less: ['引用：b.ts：x：不行'] });
  assert.deepEqual(compare(old.slice(1)).less, ['太長的檔：a.js']);
});

test('太長的檔說總行數，太長的一行說行號；剛好 300 行、140 字元可以；.gitignore 排除的與說明文件不算', () => {
  const lines = (n) => 'a();\n'.repeat(n);
  const root = project({
    'server/files/long.ts': lines(301), 'player/wide.css': `a{}\n/*${'字'.repeat(137)}*/\n`, 'test/long.test.mjs': lines(301),
    'server/files/ok.ts': `${lines(299)}//${'字'.repeat(138)}\n`,
    'web/dist/x.js': lines(900), '.gitignore': 'web/dist/\n', 'README.md': lines(900),
  });
  assert.deepEqual(problemsIn(root).map((p) => `${p.file}：${p.detail}`), [
    'player/wide.css：第 2 行 141 字元', 'server/files/long.ts：301 行', 'test/long.test.mjs：301 行',
  ]);
});

test('引用表的每一列：不准的引用都擋得住，各種寫法都算', () => {
  assertCaught([
    ['shared/a.ts', "import '../server/files/index.ts';", /shared 不能引用 server\/files/],
    ['player/a.ts', "import '../server/page/page.ts';", /player 不能引用 server\/page/],
    ['server/files/a.ts', "export * from '../library/index.ts';", /server\/files 不能引用 server\/library/],
    ['server/library/a.ts', "import type { T } from '../teacher/index.ts';", /server\/library 不能引用 server\/teacher/],
    ['server/page/a.ts', "const a = await import('../review/index.ts');", /server\/page 不能引用 server\/review/],
    ['server/review/a.ts', "let a: import('../classroom/index.ts').T;", /server\/review 不能引用 server\/classroom/],
    ['server/teacher/a.ts', "new Worker(new URL('../classroom/w.ts', import.meta.url));", /server\/teacher 不能引用 server\/classroom/],
    ['server/classroom/a.ts', "import '../http/index.ts';", /server\/classroom 不能引用 server\/http/],
    ['server/http/a.ts', "import '../teacher/index.ts';", /server\/http 不能引用 server\/teacher/],
    ['server/home/a.ts', "import '../terminal/index.ts';", /server\/home 不能引用 server\/terminal/],
    ['server/terminal/a.ts', "import '../teacher/index.ts';", /server\/terminal 不能引用 server\/teacher/],
    ['web/src/a.tsx', "import '@/../../server/home/app.ts';", /web 不能引用 server\/home/],
    ['web/src/a.css', "@import '../../server/page/a.css';", /web 不能引用 server\/page/],
    ['bin/a.ts', "import '../player/core.js';", /bin 不能引用 player/],
    ['bin/b.cjs', "require('../test/helpers.mjs');", /bin 不能引用 這裡/],
    ['server/home/b.ts', 'await import(name);', /看不出是誰/],
    ['server/home/c.ts', "const load = createRequire(import.meta.url);\nload('../terminal/x.ts');", /不能引用 server\/terminal/],
    ['server/home/d.ts', "createRequire(import.meta.url)('../terminal/x.ts');", /不能引用 server\/terminal/],
    ['server/other/a.ts', '', /server\/other 不在引用表裡/],
    ['server/loose.ts', '', /server 不在引用表裡/],
    ['lib/old.ts', '', /lib 不在引用表裡/],
  ]);
  assertFine([
    ['shared/a.ts', "import './b.ts';"], ['player/view/a.ts', "import '../../shared/a.ts'; import '../b.ts';"],
    ['server/classroom/a.ts', "import '../review/r.ts'; import '../teacher/t.ts'; import '../library/l.ts';"],
    ['server/home/a.ts', "import '../classroom/c.ts'; import '../http/h.ts';"], ['server/terminal/a.ts', "import '../classroom/c.ts';"],
    ['web/src/a.tsx', "import '@/b.ts'; import '@shared/a.ts'; import '@player/core.ts';"], ['bin/a.ts', "import '../server/home/a.ts';"],
    ['test/a.mjs', "import '../server/home/a.ts'; import '../player/core.js';"],
  ]);
});

test('套件表的每一列：不准的套件與內建模組都擋得住', () => {
  assertCaught([
    ['shared/a.ts', "import 'node:path';", /shared 不能用/], ['shared/b.ts', "import 'zod';", /shared 不能用/],
    ['shared/schemas/a.ts', "import 'fs';", /shared 不能用/], ['player/a.ts', "import 'zod';", /player 只能用/],
    ['server/home/a.ts', "import 'react';", /後端不能用前端套件/], ['server/home/b.ts', "import 'ai';", /只能在 server\/teacher/],
    ['server/teacher/a.ts', "import '@ai-sdk/openai';", /adapter/], ['server/home/c.ts', "import 'left-pad';", /沒有這個套件/],
    ['bin/a.ts', "import '@ai-sdk/openai';", /adapter/], ['web/src/a.tsx', "import 'zod';", /web 只能用/],
    ['web/src/b.tsx', "import 'node:path';", /web 只能用/], ['web/vite.config.ts', "import 'hono';", /web 只能用/],
    ['web/src/c.tsx', "import { z } from '@shared/schemas/a.ts';", /只能從 shared\/schemas 拿型別/],
    ['player/b.ts', "import { type A, b } from '../shared/schemas/a.ts';", /只能從 shared\/schemas 拿型別/],
  ]);
  assertFine([
    ['shared/schemas/a.ts', "import { z } from 'zod';"],
    ['player/a.ts', "import 'katex'; import type { A } from '../shared/schemas/a.ts';"],
    ['server/teacher/a.ts', "import 'ai'; import 'node:child_process';"], ['server/home/a.ts', "import 'hono/cookie'; import 'zod';"],
    ['web/vite.config.ts', "import 'vite'; import 'node:path'; import '@vitejs/plugin-react';"],
    ['web/src/a.tsx', "import 'react'; import 'react-dom/client'; import { type A } from '@shared/schemas/a.ts';"],
  ]);
});

test('一種圖、一家 AI 不能引用另一種；外面只能透過對照表；一家 AI 不能啟動程式、不能碰檔案鎖', () => {
  const sources = 'server/teacher/sources';
  assertCaught([
    ['player/figures/plot/a.ts', "import '../sketch/a.ts';", /一種圖不能引用另一種/],
    ['player/figures/plot/b.ts', "import type { A } from '../../../shared/board/figures/sketch/a.ts';", /一種圖不能引用另一種/],
    ['player/figures/plot/c.ts', "import { a } from '../../../shared/board/figures/plot/a.ts';", /只能引用檢查資料夾裡的型別/],
    ['player/view/a.ts', "import '../figures/plot/a.ts';", /圖只能透過對照表用/],
    ['shared/board/a.ts', "import './figures/plot/a.ts';", /圖只能透過對照表用/],
    [`${sources}/claude/a.ts`, "import '../codex/a.ts';", /一種AI不能引用另一種/],
    [`${sources}/common/a.ts`, "import '../codex/a.ts';", /AI只能透過對照表用/],
    ['server/teacher/a.ts', "import './sources/codex/a.ts';", /AI只能透過對照表用/],
    [`${sources}/claude/b.ts`, "import 'node:child_process';", /不能自己啟動程式/],
    [`${sources}/b.ts`, "import { spawn } from 'child_process';", /不能自己啟動程式/],
    [`${sources}/claude/c.ts`, "import '../../lock/index.ts';", /不能碰檔案鎖/],
    [`${sources}/claude/d.ts`, "import '../../run.ts';", /會啟動程式或碰檔案鎖/],
    ['server/teacher/run.ts', "import './spawn.ts'; import 'left-pad';", /沒有這個套件/],
    ['server/teacher/spawn.ts', "import 'node:child_process'; import 'left-pad';", /沒有這個套件/],
    [`${sources}/claude/e.ts`, "process.getBuiltinModule('node:child_process');", /不能自己啟動程式/],
    [`${sources}/claude/f.ts`, "import '../index.ts';", /從對照表會繞到另一種AI/],
    [`${sources}/openai/a.ts`, "import '@ai-sdk/openai';", /檔名含 adapter/],
    [`${sources}/openai/b.ts`, "import 'ai';", /檔名含 adapter/],
    [`${sources}/openai/adapter.ts`, "import 'hono';", /只能用 Node 內建模組與它的 SDK/],
  ]);
  assertFine([
    [`${sources}/index.ts`, "import './claude/index.ts';"],
    [`${sources}/claude/index.ts`, "import type { A } from '../../run.ts'; import '../../plain.ts';"],
    ['server/teacher/run.ts', "import 'node:child_process';"], ['server/teacher/a.ts', "import './sources/index.ts';"],
    [`${sources}/openai/adapter.ts`, "import '@ai-sdk/openai'; import 'ai'; import '../common/a.ts'; import 'node:fs';"],
    ['player/figures/plot/a.ts', "import type { A } from '../../../shared/board/figures/plot/a.ts'; import '../helper.ts';"],
  ]);
});

test('T17 一種圖只有檢查或只有畫法、兩張對照表的順序不同、資料夾沒寫進對照表：都說出是哪一種', () => {
  const [checks, drawings] = ['shared/board/figures', 'player/figures'];
  const side = (dir, table, folders = table) => ({
    [`${dir}/index.ts`]: `export const FIGURES: Record<string, object> = { ${table.join(', ')} };`,
    ...Object.fromEntries(folders.map((kind) => [`${dir}/${kind}/index.ts`, ''])),
  });
  const problems = (...sides) => problemsIn(project(Object.assign({}, ...sides))).map((p) => `${p.file}：${p.detail}`);
  assert.deepEqual(problems(side(checks, ['sketch', 'plot']), side(drawings, ['sketch', 'plot'])), []);
  assert.deepEqual(problems(side(checks, ['sketch', 'plot', 'map']), side(drawings, ['sketch', 'plot'])),
    [`${drawings}/index.ts：map 只有檢查，沒有畫法`]);
  assert.deepEqual(problems(side(checks, ['sketch', 'plot']), side(drawings, ['map', 'sketch', 'plot'])),
    [`${checks}/index.ts：map 只有畫法，沒有檢查`]);
  assert.deepEqual(problems(side(checks, ['sketch', 'plot', 'play']), side(drawings, ['sketch', 'play', 'plot'])),
    [`${drawings}/index.ts：兩張對照表的順序不同：第 2 個，檢查是 plot，畫法是 play`]);
  assert.deepEqual(problems(side(checks, ['sketch'], ['sketch', 'map']), side(drawings, ['sketch', 'plot'], ['sketch'])), [
    `${checks}/index.ts：資料夾 map 沒有寫進對照表`, `${drawings}/index.ts：對照表的 plot 沒有自己的資料夾`,
    `${checks}/index.ts：plot 只有畫法，沒有檢查`,
  ]);
  assert.deepEqual(problems(side(checks, ['sketch'])), [`${drawings}/index.ts：找不到對照表 FIGURES`]);
});

test('一種圖的畫法不能自己放 HTML、SVG 或框，要用共用的工具', () => {
  assertCaught([
    ['player/figures/map/a.ts', "el.innerHTML = '<b>';", /innerHTML/],
    ['player/figures/map/b.ts', "import { sanitizeSvg } from '../../view/svg.ts';", /sanitizeSvg/],
    ['player/figures/map/c.ts', "h('iframe', {});", /iframe/],
    ['player/figures/map/d.ts', "el['insertAdjacentHTML']('beforeend', x);", /insertAdjacentHTML/],
  ]);
  assertFine([['player/figures/tools.ts', "import { sanitizeSvg } from '../view/svg.ts';"],
    ['player/figures/map/a.ts', "import { putSvg } from '../tools.ts'; putSvg(it, x);"]]);
});

test('課程庫以外寫出課程資料夾的檔名、拿檔名表或寫入鎖都擋得住；註解、整句說明、首頁啟動登記不算', () => {
  assertCaught([
    ['server/home/a.ts', "read(dir, 'lesson.json');", /寫出檔名 lesson\.json/],
    ['server/terminal/a.ts', 'read(`${dir}/events.jsonl`);', /寫出檔名/], ['bin/a.ts', "read(dir + '/home.json');", /寫出檔名/],
    ['server/review/a.ts', 'use(library.FILES);', /檔名表/], ['server/files/a.ts', "read('.lock');", /寫出檔名/],
    ['server/home/b.ts', "read(dir + '/meta.json');", /寫出檔名/],
    ['server/classroom/a.ts', "import { withLock as w } from '../library/store.ts';", /寫入鎖 withLock/],
    ['server/files/lock.ts', "read('events.jsonl');", /寫出檔名/], ['server/files/lock.ts', "read(dir + '/.lock');", /寫出檔名/],
    ['server/classroom/b.ts', "import { writerFor as w } from '../library/store.ts';", /寫入鎖 writerFor/],
    ['bin/b.ts', 'store.withLockSync(dir, run);', /寫入鎖 withLockSync/], ['server/home/claim.ts', "read('home.json');", /寫出檔名/],
  ]);
  assertFine([
    ['server/library/a.ts', "withLock(dir, () => read('lesson.json'));"],
    ['server/home/claim.ts', "withLock(dir, () => read('home-server.json'));"],
    ['server/home/a.ts', "// lesson.json\nsay('課程的 lesson.json 讀不出來');"],
    ['server/files/lock.ts', "export function withLock() { open('.lock'); }"],
    ['test/a.mjs', "read('lesson.json');"], ['web/src/a.ts', "show('review.html');"],
  ]);
});

test('server、shared、player、bin 用 any 或關掉檢查的註解都擋得住；說明文字裡的 any 不算', () => {
  assertCaught([
    ['server/files/a.ts', 'export const a = (x: any) => x;', /用了 any/], ['shared/a.ts', 'export type A = Array<any>;', /用了 any/],
    ['player/a.ts', '// @ts-ignore\nf();', /關掉檢查/], ['bin/a.ts', '/* @ts-expect-error */ f();', /關掉檢查/],
    ['server/home/a.ts', '// @ts-nocheck', /關掉檢查/], ['player/b.js', '/** @type {any} */\nlet a;', /註解裡的型別用了 any/],
    ['player/c.js', '/** @param {{ a: { b: string },\n * c: any }} x */\nlet a;', /註解裡的型別用了 any/],
  ]);
  assertFine([['server/files/a.ts', "// any of them\nexport const any = 'any';"], ['test/a.mjs', '// @ts-ignore']]);
});
