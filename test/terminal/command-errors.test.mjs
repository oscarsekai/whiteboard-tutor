// 寫錯的白板指令與教案：錯誤文字會送回去讓 AI 照著改，一個字都不能變。案例與文字都在基準資料裡。
// 重存文字：WHITEBOARD_TUTOR_SAVE_BASELINE=1 node --test test/terminal/command-errors.test.mjs
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { bin, choices, jsonl, makeHome, newLesson, sendTurn, skillDir, write } from '../helpers.mjs';

const file = path.join(skillDir, 'test', 'fixtures', 'command-errors.json');
/** full 是先把每堂的上限用完的那幾回合。cases 每一項：name；full 是送到用完上限的那堂課；send 是送出的指令，或 plan 是教案全文；part 是前段；key 是有生圖 key；expected 是印在 stderr 的字。 */
const { full, cases } = JSON.parse(fs.readFileSync(file, 'utf8'));

const run = (args, env, input) => new Promise((resolve) => {
  const child = spawn(process.execPath, [bin, ...args], { env });
  const got = { stdout: '', stderr: '' };
  child.stdout.on('data', (d) => (got.stdout += d));
  child.stderr.on('data', (d) => (got.stderr += d));
  child.on('close', (status) => resolve({ ...got, status }));
  child.stdin.end(input);
});

test('寫錯的白板指令與教案：每一種的錯誤文字與先後順序都跟基準相同，課程沒有被改', async () => {
  const h = makeHome();
  const dir = newLesson(h, '錯誤文字');
  sendTurn(h, dir, [write('n1', '<p>快取在記憶體</p>', 'old', '舊白板'), choices()]);
  const used = newLesson(h, '用完上限');
  h.env.GEMINI_API_KEY = 'test-key'; // 沒有 key 不能送 picture
  for (const turn of full) sendTurn(h, used, turn);
  delete h.env.GEMINI_API_KEY;
  const texts = () => [dir, used].flatMap((d) => ['commands.jsonl', 'blueprint.md'].map((f) => fs.readFileSync(path.join(d, f), 'utf8')));
  const before = texts();
  const waiting = [...cases];
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let c = waiting.shift(); c; c = waiting.shift()) {
      const args = c.plan === undefined ? ['turn', c.full ? used : dir, '-', ...(c.part ? ['--part'] : [])] : ['plan', dir, '-'];
      c.got = await run(args, { ...h.env, ...(c.key ? { GEMINI_API_KEY: 'test-key' } : {}) }, c.plan ?? jsonl(c.send));
    }
  }));
  if (process.env.WHITEBOARD_TUTOR_SAVE_BASELINE) {
    const lines = (list) => `[\n${list.map((x) => JSON.stringify(x)).join(',\n')}\n]`;
    const saved = cases.map(({ got, ...c }) => ({ ...c, expected: got.stderr }));
    fs.writeFileSync(file, `{"full": ${lines(full)}, "cases": ${lines(saved)}}\n`);
    return;
  }
  assert.ok(cases.length > 90);
  for (const c of cases) assert.deepEqual(c.got, { stdout: '', stderr: c.expected, status: 1 }, c.name);
  assert.deepEqual(texts(), before);
});
