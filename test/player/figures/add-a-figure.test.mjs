// T18：在專案的副本裡真的加一種圖，只動兩個新資料夾、兩張對照表與老師的規則，就能檢查、逐步講解、重播、放進複習包。
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { browser, closeBrowser } from '../../browser.mjs';
import { choices, commands, freshCopy, jsonl, newLesson, say, sendTurn } from '../../helpers.mjs';
import { using } from '../../page/project-helpers.mjs';
import { startServer } from '../../server-helpers.mjs';
import { compareKnown, problemsIn } from '../../structure/rules.mjs';

after(closeBrowser);

const CHECK = `// 時間軸的檢查。
import { stepProblems, type FigureCheck } from '../figure.ts';

export const timeline: FigureCheck = {
  problems: ({ years }) => (Array.isArray(years) && years.length ? [] : ['timeline 要帶 years（年份的陣列）']),
  walk({ walk, years }, { limits }) {
    if (!Array.isArray(walk)) return ['walk 要是陣列，每項是 {year, words}'];
    const known: unknown[] = Array.isArray(years) ? years : [];
    return stepProblems(walk, '{year, words}', limits, ({ year }, at) => (
      known.includes(year) ? [] : [\`\${at}的 year \${year} 不在 years 裡\`]));
  },
  quota: {
    perTurn: 1, perLesson: 9,
    problems: (incoming, { perTurn }) => (incoming.length > perTurn ? [\`一回合最多 \${perTurn} 條 timeline\`] : []),
  },
};
`;
const DRAW = `// 時間軸：講到哪一年，那一年變深。
import { h } from '../../dom.ts';
import { anim, FADE_IN } from '../../ink/pen.ts';
import type { MakeFigure } from '../figure.ts';
import { addCaption, fadeIn } from '../tools.ts';
import './timeline.css';

export const timeline: MakeFigure = ({ speed }) => ({
  draw(it) {
    const years: unknown[] = Array.isArray(it.cmd.years) ? it.cmd.years : [];
    it.el.append(h('div', { class: 'wb-timeline' }, ...years.map((year) => h('b', { text: String(year) }))));
    addCaption(it, it.cmd.caption);
    return { el: it.el, animate: () => [fadeIn(it, speed())] };
  },
  step(it, { year }) {
    const mark = [...it.el.querySelectorAll('b')].find((b) => b.textContent === String(year));
    if (!mark) return null;
    mark.classList.add('is-told');
    return { el: it.el, animate: () => [anim(mark, FADE_IN, 100 / speed())] };
  },
});
`;

/** 照使用者故事 10 加一種圖；回傳動到的檔。 */
function addTimeline(project) {
  const write = (file, code) => {
    fs.mkdirSync(path.join(project, path.dirname(file)), { recursive: true });
    fs.writeFileSync(path.join(project, file), code);
  };
  write('shared/board/figures/timeline/index.ts', CHECK);
  write('player/figures/timeline/index.ts', DRAW);
  write('player/figures/timeline/timeline.css', '.wb-timeline b.is-told { color: rgb(1, 2, 3); }\n');
  for (const file of ['shared/board/figures/index.ts', 'player/figures/index.ts']) {
    const code = fs.readFileSync(path.join(project, file), 'utf8');
    const added = code.replace("from './play/index.ts';\n", "$&import { timeline } from './timeline/index.ts';\n")
      .replace('play };', 'play, timeline };');
    assert.equal(added.split('timeline').length, 4, `${file} 補上一行引用與一項`);
    write(file, added);
  }
  const rules = path.join(project, 'references', 'whiteboard-dsl.md');
  fs.appendFileSync(rules, '\n時間軸（`timeline`）：帶 `years`；可加 `walk`，每項是 `{year, words}`。\n');
}

const timeline = (more = {}) => ({
  do: 'show', id: 't', board: 'b', title: '白板', as: 'timeline', caption: '三個年份', years: [1900, 1950, 2000],
  walk: [{ year: 1950, words: '先看中間這一年' }, { year: 2000, words: '再看最後這一年' }], ...more,
});
const told = (page) => page.locator('.wb-timeline .is-told').allTextContents();

test('T18 照說明加一種圖：檢查、逐步講解、重新整理、複習包都能用，沒有動到其他檔', async () => {
  const project = freshCopy();
  const git = (...args) => execFileSync('git', ['-C', project, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { encoding: 'utf8' });
  git('init', '-q');
  git('add', '-A');
  git('commit', '-qm', 'before');
  addTimeline(project);
  assert.deepEqual(git('status', '--porcelain', '-uall').trim().split('\n').map((l) => l.trim().split(' ').at(-1)).sort(), [
    'player/figures/index.ts', 'player/figures/timeline/index.ts', 'player/figures/timeline/timeline.css',
    'references/whiteboard-dsl.md', 'shared/board/figures/index.ts', 'shared/board/figures/timeline/index.ts',
  ]);
  const known = JSON.parse(fs.readFileSync(path.join(project, 'test', 'structure', 'known-problems.json'), 'utf8'));
  assert.deepEqual(compareKnown(problemsIn(project), known).more, [], '結構測試照樣過');
  const tsc = path.join(project, 'node_modules', 'typescript', 'bin', 'tsc');
  await Promise.all(['.', 'player'].map((dir) => promisify(execFile)(process.execPath, [tsc, '-p', dir], { cwd: project })));

  const h = using(project);
  const dir = newLesson(h, '年份');
  const refused = (cmds) => h.run(['turn', dir, '-'], { input: jsonl([...cmds, choices()]) }).stderr;
  assert.match(refused([timeline({ years: [], walk: undefined })]), /timeline 要帶 years/);
  assert.match(refused([timeline({ walk: [{ year: 1800, words: '沒有' }] })]), /walk 第 1 項的 year 1800 不在 years 裡/);
  assert.match(refused([timeline(), timeline({ id: 't2' })]), /第 1、2 條（show）：一回合最多 1 條 timeline/);
  assert.match(refused([timeline({ as: 'movie' })]), /as 只能是 sketch、plot、picture、play、timeline/);
  assert.match(refused([timeline({ soon: true })]), /soon 只能是 true，而且只能用在 as 是 play 的圖/);

  const page = await (await browser()).newPage({ locale: 'zh-TW' });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const server = await startServer(h, dir);
  try {
    await page.goto(`${server.url}?cps=2`);
    sendTurn(h, dir, [timeline(), say('講完了'), choices()]);
    assert.equal(commands(dir).length, 3);
    const says = (words) => page.waitForFunction((w) => document.querySelector('.wb-transcript').textContent === w, words, { polling: 10 });
    await says('先看中間這一年');
    await page.locator('.wb-timeline .is-told').first().waitFor();
    assert.deepEqual(await told(page), ['1950'], '講到哪一年才動哪一年');
    await page.locator('.wb-choice').first().waitFor();
    assert.deepEqual(await told(page), ['1950', '2000']);
    assert.equal(await page.locator('.is-told').first().evaluate((el) => getComputedStyle(el).color), 'rgb(1, 2, 3)', '自己的樣式有進來');
    await page.reload();
    await page.locator('.wb-choice').first().waitFor();
    assert.deepEqual(await told(page), ['1950', '2000'], '重新整理後是講完的樣子');

    h.run(['end', dir]);
    sendTurn(h, dir, [say('今天看了三個年份')], { final: true });
  } finally {
    await server.stop();
  }
  await page.goto(pathToFileURL(path.join(dir, 'review.html')).href);
  await page.locator('.wb-choice').first().waitFor();
  await page.locator('.wb-showall').click();
  assert.deepEqual(await told(page), ['1950', '2000']);
  assert.equal(await page.locator('figcaption').innerText(), '三個年份');
  assert.deepEqual(errors, []);
  await page.close();
});
