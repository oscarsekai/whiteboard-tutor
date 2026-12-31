// 既有終端機流程的輸出與結束碼，跟存下的基準逐字比對。
// 重存基準：WHITEBOARD_TUTOR_SAVE_BASELINE=1 node --test test/terminal/baseline.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { makeHome, skillDir, today, jsonl, choices, write, question, say, VALID_BLUEPRINT } from '../helpers.mjs';
import { startServer, postEvent } from '../server-helpers.mjs';

const file = path.join(skillDir, 'test', 'fixtures', 'cli-baseline.json');

test('T95 既有子命令的輸出與結束碼跟基準相同', async () => {
  const h = makeHome();
  const steps = [];
  const clean = (s) => s.split(h.home).join('<home>').replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, '<time>').split(today()).join('<date>')
    .replace(/localhost:\d+/g, 'localhost:<port>').replace(/（pid \d+，port \d+）/g, '（pid <pid>，port <port>）');
  const run = (label, args, input) => {
    const r = h.run(args, { input, cwd: h.home });
    steps.push({ label, status: r.status, stdout: clean(r.stdout), stderr: clean(r.stderr) });
    return r;
  };
  run('沒有子命令', []);
  run('new 缺標題', ['new']);
  run('new 模式不對', ['new', '--title', 'x', '--mode', 'bad']);
  run('new 口吻不對', ['new', '--title', 'x', '--tutor', 'nobody']);
  run('new 教材不存在', ['new', '--title', 'x', '--source', 'nope.pdf']);
  const { dir } = JSON.parse(
    run('new', ['new', '--title', 'Redis 為什麼快？', '--mode', 'exam', '--tutor', 'detective', '--source', 'https://redis.io/']).stdout,
  );
  run('new 同名', ['new', '--title', 'Redis 為什麼快？']);
  steps.push({ label: 'lesson.json', text: clean(fs.readFileSync(path.join(dir, 'lesson.json'), 'utf8')) });
  run('不是白板課資料夾', ['plan', h.home, '-'], 'x');
  const turn1 = jsonl([say('開始'), write('a', '<p>快取在記憶體</p>', 's', '快取'), choices()]);
  run('turn 沒有教案', ['turn', dir, '-'], turn1);
  run('plan 不合格', ['plan', dir, '-'], '快取為什麼快');
  run('plan', ['plan', dir, '-'], VALID_BLUEPRINT);
  run('turn 不合格', ['turn', dir, '-'], jsonl([{ do: 'say' }]));
  run('turn', ['turn', dir, '-'], turn1);
  run('wait 逾時', ['wait', dir, '--after', '1', '--timeout', '0.2']);
  run('wait 參數不對', ['wait', dir, '--after', '-1']);
  run('say', ['say', dir, '為什麼？']);
  run('say 空白', ['say', dir, ' ']);
  run('tutor', ['tutor', dir, 'fixer']);
  run('wait', ['wait', dir, '--after', '1']);
  run('turn 前段', ['turn', dir, '-', '--part'], jsonl([say('因為')]));
  run('turn 後段少了題目', ['turn', dir, '-'], jsonl([choices(['對', '不對'], 'quiz')]));
  run('turn 後段', ['turn', dir, '-'], jsonl([question('q', '<p>快取比較快？</p>', 's'), choices(['對', '不對'], 'quiz')]));
  run('turn 還沒下課就收尾', ['turn', dir, '-', '--final'], jsonl([say('再見')]));
  const s = await startServer(h, dir);
  run('serve 重複', ['serve', dir]);
  const r = await postEvent(s.url, { name: 'learner_said', type: 'choice', text: '對', about: 'quiz', forTurn: 2, optionIndex: 0 });
  steps.push({ label: 'POST /event', status: r.status, body: r.text });
  steps.push({ label: 'serve', stdout: clean(s.stdout()) });
  run('end', ['end', dir]);
  run('end 再一次', ['end', dir]);
  run('turn 下課後', ['turn', dir, '-'], turn1);
  run('turn 收尾', ['turn', dir, '-', '--final'], jsonl([say('重點整理')]));
  run('export', ['export', dir]);
  run('stop', ['stop', dir]);
  steps.push({ label: 'serve 結束', ...(await s.exited) });
  run('stop 沒有 server', ['stop', dir]);
  for (const f of ['events.jsonl', 'commands.jsonl']) steps.push({ label: f, text: clean(fs.readFileSync(path.join(dir, f), 'utf8')) });
  steps.push({ label: '檔案', files: fs.readdirSync(dir).sort() });
  if (process.env.WHITEBOARD_TUTOR_SAVE_BASELINE) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(steps, null, 2) + '\n');
  }
  assert.deepEqual(steps, JSON.parse(fs.readFileSync(file, 'utf8')));
});
