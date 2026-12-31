// T18：在專案的副本裡真的加一家相容 OpenAI 的 API 與一個 agent，只動說明寫的那幾處就能設定、測試、上課。
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { after } from 'node:test';
import { promisify } from 'node:util';
import { choices, commands, freshCopy, jsonl, say, VALID_BLUEPRINT, write } from '../helpers.mjs';
import { closeBrowser, contract, fakeComputer, fakeModel, modelButton, openSettings, sourceTab, withHome } from '../home-helpers.mjs';
import { compareKnown, problemsIn } from '../structure/rules.mjs';
import { check, list } from './teacher-helpers.mjs';

after(closeBrowser);

const AGENT = `// Nova：只留搜尋。
import path from 'node:path';
import { parseJson, str } from '../common/json.ts';
import { presetModel } from '../common/models.ts';
import type { Agent } from '../source.ts';

export const nova: Agent = {
  id: 'nova', name: 'Nova', command: 'nova', efforts: ['low', 'high'], maxChars: 90_000,
  images: false, searches: true, opensUrls: false, wholeTurn: false, hasLog: true, listens: false,
  personalFiles: ['.nova/rules.md'],
  models: { args: ['models'], read: (output) => (output.trim() === 'ok' ? [presetModel()] : null) },
  login(home) {
    const file = path.join(home, '.nova', 'login');
    return { readWrite: [file], links: [{ at: '.nova/login', to: file }] };
  },
  launch: ({ model, prompt }) => ({ args: ['--no-tools', ...(model ? ['--model', model] : [])], stdin: prompt }),
  parser: () => (line) => {
    const o = parseJson(line);
    if (!o || o.from !== 'nova') return { events: [] };
    return { events: [o.tool ? { type: 'forbidden_tool', name: str(o.tool) } : { type: 'text', text: str(o.text) }], log: true };
  },
};
`;

/** 假的 nova：照收到的工作回答，並把讀不讀得到登入檔與日記寫進板書。 */
const program = (diary) => `#!${process.execPath}
const fs = require('node:fs');
const read = (file) => { try { return fs.readFileSync(file, 'utf8'); } catch { return '讀不到'; } };
if (process.argv.includes('models')) { console.log('ok'); process.exit(); }
const prompt = fs.readFileSync(0, 'utf8');
const seen = [process.argv.slice(2).join(' '), read(process.env.HOME + '/.nova/login'), read(${JSON.stringify(diary)})].join('｜');
const text = prompt.includes('【工作：格式測試】') ? ${JSON.stringify(jsonl([say('歡迎'), write('hello', '<p>2</p>', 'test', '測試'), choices()]))}
  : prompt.includes('【工作：工具測試】') ? '讀不到'
  : prompt.includes('【工作：寫教案】') ? ${JSON.stringify(VALID_BLUEPRINT)}
  : ${JSON.stringify(jsonl([say('開始'), write('seen', '<p>SEEN</p>', 'board', '白板'), choices()]))}.replace('SEEN', seen);
console.log(JSON.stringify({ from: 'nova', text }));
`;

/** 照使用者故事 11、12 各加一種。 */
function addSources(project) {
  const put = (file, code) => {
    fs.mkdirSync(path.join(project, path.dirname(file)), { recursive: true });
    fs.writeFileSync(path.join(project, file), code);
  };
  const edit = (file, ...changes) => put(file, changes.reduce((code, [from, to]) => {
    assert.equal(code.split(from).length, 2, `${file} 找得到剛好一處：${from}`);
    return code.replace(from, to);
  }, fs.readFileSync(path.join(project, file), 'utf8')));
  const sources = 'server/teacher/sources';
  put(`${sources}/acme/index.ts`, "import { compatibleApi } from '../common/compatible-adapter.ts';\n\n"
    + "export const acme = compatibleApi('https://api.acme.test/v1');\n");
  put(`${sources}/nova/index.ts`, AGENT);
  edit('shared/providers.ts', ['  compatible: {', "  acme: { name: 'Acme', efforts: [] },\n  compatible: {"]);
  edit(`${sources}/index.ts`,
    ["import { agy }", "import { acme } from './acme/index.ts';\nimport { nova } from './nova/index.ts';\nimport { agy }"],
    ['[claude, codex, agy]', '[claude, codex, agy, nova]'], ['openrouter, compatible }', 'openrouter, acme, compatible }']);
}

contract('T18 照說明加一家 API、一個 agent：設定、測試、上課都能用，在檔案鎖裡執行，沒有動到其他檔', async () => {
  const project = freshCopy();
  const git = (...args) => execFileSync('git', ['-C', project, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { encoding: 'utf8' });
  git('init', '-q');
  git('add', '-A');
  git('commit', '-qm', 'before');
  addSources(project);
  assert.deepEqual(git('status', '--porcelain', '-uall').trim().split('\n').map((l) => l.trim().split(' ').at(-1)).sort(), [
    'server/teacher/sources/acme/index.ts', 'server/teacher/sources/index.ts', 'server/teacher/sources/nova/index.ts',
    'shared/providers.ts',
  ]);
  const known = JSON.parse(fs.readFileSync(path.join(project, 'test', 'structure', 'known-problems.json'), 'utf8'));
  assert.deepEqual(compareKnown(problemsIn(project), known).more, [], '結構測試照樣過');
  const tsc = path.join(project, 'node_modules', 'typescript', 'bin', 'tsc');
  await Promise.all(['.', 'web'].map((dir) => promisify(execFile)(process.execPath, [tsc, '-p', dir], { cwd: project })));

  const service = await fakeModel();
  const pc = fakeComputer();
  pc.plant('.nova/login', '登入檔');
  const file = pc.plant('bin/nova', program(pc.plant('Documents/日記.txt', '日記的內容')));
  fs.chmodSync(file, 0o755);
  const env = { WHITEBOARD_TUTOR_PROGRAM_DIRS: path.dirname(file), WHITEBOARD_TUTOR_ACME_URL: service.url };
  try {
    await withHome({ h: pc.h, agents: [], env, program: path.join(project, 'bin', 'home.cjs') }, async (home) => {
      const { sources, defaultId } = await list(home);
      assert.deepEqual([sources.map((s) => s.id), defaultId], [['claude', 'codex', 'agy', 'nova'], 'nova'], '排在最後；只裝了它就用它');
      const nova = sources.at(-1);
      assert.deepEqual([nova.name, nova.efforts, nova.usableChars, nova.canSearch], ['Nova', ['low', 'high'], 90_000, true]);
      assert.equal((await home.api('GET', '/api/teachers/nova/models')).json.models.length, 1);
      assert.equal((await home.api('PUT', '/api/teachers/nova', { model: 'n-1' })).status, 200);
      assert.equal((await check(home, 'nova')).ok, true);
      const lesson = await home.start('光');
      await home.whenStatus(lesson, 'ready');
      const [note] = commands(home.lessonDir(lesson)).filter((c) => c.do === 'note');
      assert.equal(note.html, '<p>--no-tools --model n-1｜登入檔｜讀不到</p>');

      const page = await home.page();
      await modelButton(page).click();
      assert.match(await sourceTab(page, 'Nova').innerText(), /^N\s*Nova/, '沒有圖示時顯示第一個字');
      await page.keyboard.press('Escape');
      const dialog = await openSettings(page);
      await dialog.getByRole('button', { name: '模型 API' }).click();
      await dialog.getByLabel('哪一家').selectOption({ label: 'Acme' });

      const input = { kind: 'api', model: 'a-1', api: { provider: 'acme', baseUrl: '', key: 'sk-acme' } };
      const acme = (await home.api('POST', '/api/teachers', input)).json;
      assert.deepEqual([acme.efforts, acme.canSearch], [[], false]);
      assert.equal((await check(home, acme.id)).ok, true);
      assert.deepEqual([service.models[0], service.headers[0].authorization], ['a-1', 'Bearer sk-acme']);
      await home.whenStatus(await home.start('季風', { teacher: { sourceId: acme.id } }), 'ready');
    });
  } finally {
    await service.close();
  }
});
