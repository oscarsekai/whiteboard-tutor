// 等學習者的訊息、say、end：T14–T18。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  makeHome, newLesson, events, commands, jsonl, choices, write, question, say, sendTurn, sleep, waitInBackground,
} from '../helpers.mjs';

const parseLines = (s) => s.trim().split('\n').map((l) => JSON.parse(l));

test('T14 只有 session_started 時 wait 不結束、逾時結束碼 2；有學習者訊息時立刻印出', async () => {
  const h = makeHome();
  const dir = newLesson(h);
  const t0 = Date.now();
  const r = await waitInBackground(h, [dir, '--after', '0', '--timeout', '1']).done;
  assert.equal(r.status, 2);
  assert.equal(r.stdout, '');
  assert.ok(Date.now() - t0 >= 900);
  h.run(['say', dir, '第一句']);
  h.run(['say', dir, '第二句']);
  const r2 = await waitInBackground(h, [dir, '--after', '0']).done;
  assert.equal(r2.status, 0);
  const lines = parseLines(r2.stdout);
  assert.equal(lines.length, 3);
  assert.deepEqual(lines.slice(0, 2).map((e) => [e.seq, e.text]), [[2, '第一句'], [3, '第二句']]);
  assert.deepEqual(lines[2], { cursor: 3 });
});

test('T15 期間沒有事件時約 1 秒後結束碼 2、stdout 沒有輸出', async () => {
  const h = makeHome();
  const dir = newLesson(h);
  const t0 = Date.now();
  const r = await waitInBackground(h, [dir, '--after', '1', '--timeout', '1']).done;
  const elapsed = Date.now() - t0;
  assert.equal(r.status, 2);
  assert.equal(r.stdout, '');
  assert.ok(elapsed >= 900 && elapsed < 2500, `${elapsed}ms`);
});

test('T16 背景 wait 收到 say 的終端訊息；用它的 cursor 再等不會重收', async () => {
  const h = makeHome();
  const dir = newLesson(h);
  const bg = waitInBackground(h, [dir, '--after', '1']);
  await sleep(300);
  const sent = h.run(['say', dir, '聽不懂']);
  assert.equal(sent.status, 0, sent.stderr);
  assert.deepEqual(JSON.parse(sent.stdout), { seq: 2 });
  const r = await bg.done;
  assert.equal(r.status, 0);
  const [ev, cur] = parseLines(r.stdout);
  assert.equal(ev.name, 'learner_said');
  assert.equal(ev.type, 'terminal');
  assert.equal(ev.text, '聽不懂');
  assert.equal(ev.seq, 2);
  assert.deepEqual(cur, { cursor: 2 });
  const stored = events(dir).at(-1);
  assert.deepEqual(stored, ev);
  const again = await waitInBackground(h, [dir, '--after', String(cur.cursor), '--timeout', '1']).done;
  assert.equal(again.status, 2);
  assert.equal(again.stdout, '');
});

test('say 文字是空的時非 0', () => {
  const h = makeHome();
  const dir = newLesson(h);
  const r = h.run(['say', dir, '   ']);
  assert.notEqual(r.status, 0);
  assert.equal(r.stdout, '');
});

test('T18 下課前後的限制、收尾回合、export', () => {
  const h = makeHome();
  const dir = newLesson(h);
  sendTurn(h, dir, [write('intro', '<p>開場</p>', 'redis_arch', 'Redis 架構'), say('開場'), choices()]);
  const finalTurn = jsonl([say('今天的重點是…')]);
  assert.notEqual(h.run(['turn', dir, '-', '--final'], { input: finalTurn }).status, 0, '還沒下課');
  const e1 = h.run(['end', dir]);
  assert.equal(e1.status, 0, e1.stderr);
  const seq = JSON.parse(e1.stdout).seq;
  assert.equal(events(dir).filter((e) => e.name === 'lesson_ended').length, 1);
  const e2 = h.run(['end', dir]);
  assert.deepEqual(JSON.parse(e2.stdout), { seq });
  assert.equal(events(dir).filter((e) => e.name === 'lesson_ended').length, 1);
  assert.notEqual(h.run(['say', dir, '還有問題']).status, 0);
  assert.notEqual(h.run(['turn', dir, '-'], { input: jsonl([say('x'), choices()]) }).status, 0, '一般回合');
  assert.notEqual(h.run(['turn', dir, '-', '--final'], { input: jsonl([write('intro', '<p>收</p>')]) }).status, 0, '沒有 say');
  const ok = h.run(['turn', dir, '-', '--final'], { input: jsonl([write('intro', '<p>重點</p>'), say('今天的重點是…')]) });
  assert.equal(ok.status, 0, ok.stderr);
  assert.deepEqual(JSON.parse(ok.stdout), { turn: 2, count: 2 });
  assert.ok(commands(dir).filter((c) => c.turn === 2).every((c) => c.closing === true));
  assert.notEqual(h.run(['turn', dir, '-', '--final'], { input: finalTurn }).status, 0, '再送');
  const x1 = h.run(['export', dir]);
  assert.equal(x1.status, 0, x1.stderr);
  const file = x1.stdout.trim();
  assert.equal(file, path.join(dir, 'review.html'));
  assert.ok(fs.existsSync(file));
  fs.writeFileSync(file, 'old');
  assert.equal(h.run(['export', dir]).status, 0);
  assert.notEqual(fs.readFileSync(file, 'utf8'), 'old');
});

test('N7 write 結尾：在終端機打的字、按退路選項都記成對那一回合的回答', () => {
  const h = makeHome();
  const dir = newLesson(h);
  sendTurn(
    h, dir, [say('你先算'), question('a', '<p>x + 3 = 10</p>', 'redis_arch', 'R'), { ...choices(['先給我提示'], 'write'), task: '寫出你的每一步' }],
  );
  assert.equal(h.run(['say', dir, 'x = 10 - 3 = 7']).status, 0);
  const said = events(dir).at(-1);
  assert.deepEqual([said.type, said.text, said.forTurn], ['terminal', 'x = 10 - 3 = 7', 1]);
  sendTurn(h, dir, [say('對了'), choices()]);
  h.run(['say', dir, '那如果是減呢']);
  assert.equal('forTurn' in events(dir).at(-1), false, '不是請學習者寫的回合照舊');
});
