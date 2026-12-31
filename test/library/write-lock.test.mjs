// 等寫入鎖的時候，課被另一邊拿去上了：T50。
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import { events, newLesson, sendTurn, sleep, tempDir } from '../helpers.mjs';
import { plainTurn } from '../fake-teacher.mjs';
import { withHome } from '../home-helpers.mjs';

const children = [];
after(() => children.forEach((c) => c.kill('SIGKILL')));

/** 看起來像這堂課的白板 server 的程序；首頁靠指令與開始時間認。 */
function fakeWhiteboard() {
  const program = path.join(tempDir('wb-serve-'), 'whiteboard.mjs');
  fs.writeFileSync(program, 'setInterval(() => {}, 1e6);');
  const child = spawn(process.execPath, [program, 'serve', 'lesson'], { stdio: 'ignore' });
  children.push(child);
  return child.pid;
}
const markTerminal = (dir, pid) =>
  fs.writeFileSync(path.join(dir, 'server.json'), JSON.stringify({ port: 1, pid, startedAt: new Date().toISOString() }));

/** 占住寫入鎖，送出 send，等它也在等鎖時做 change，再放開鎖。回傳 send 的結果。 */
async function whileWaiting(dir, send, change) {
  const lock = path.join(dir, '.lock');
  fs.writeFileSync(lock, JSON.stringify({ pid: process.pid, at: new Date().toISOString() }), { flag: 'wx' });
  let done = false;
  const result = send().finally(() => (done = true));
  await sleep(800); // 等鎖最多兩秒
  assert.equal(done, false, '還在等鎖');
  change();
  fs.rmSync(lock);
  return result;
}
const terminalLesson = (home, title) => {
  const dir = newLesson(home.h, title);
  sendTurn(home.h, dir, plainTurn(1));
  return { dir, id: path.basename(dir) };
};
const read = (dir, name) => fs.readFileSync(path.join(dir, name), 'utf8');

test('T50 等鎖時課在終端機打開了：換講話的老師照樣成功，發問與結束被拒絕、課沒有被改', () => withHome({}, async (home) => {
  const pid = fakeWhiteboard();
  const tutor = terminalLesson(home, '換老師');
  const change = () => home.api('PATCH', `/api/lessons/${tutor.id}`, { tutor: 'fixer' });
  const changed = await whileWaiting(tutor.dir, change, () => markTerminal(tutor.dir, pid));
  assert.equal(changed.status, 200);
  assert.equal(JSON.parse(read(tutor.dir, 'lesson.json')).tutor, 'fixer');
  assert.equal(events(tutor.dir).at(-1).name, 'tutor_changed');

  for (const event of [{ kind: 'ask', type: 'chat', text: '為什麼？' }, { kind: 'answer', turn: 1, optionIndex: 0 }, { kind: 'end' }]) {
    const { dir, id } = terminalLesson(home, `網頁寫入 ${event.kind}`);
    const before = ['events.jsonl', 'commands.jsonl', 'lesson.json'].map((f) => read(dir, f));
    const res = await whileWaiting(dir, () => home.api('POST', `/api/lessons/${id}/events`, event), () => markTerminal(dir, pid));
    assert.deepEqual([res.status, res.json.error], [409, { code: 'terminal', message: '這堂課正在終端機上課' }], event.kind);
    assert.deepEqual(['events.jsonl', 'commands.jsonl', 'lesson.json'].map((f) => read(dir, f)), before);
  }
}));

test('T50 等鎖時課被網頁接手了：終端機寫入被拒絕、課沒有被改', () => withHome({}, async (home) => {
  const { dir, id } = terminalLesson(home, '終端機寫入');
  // 從網頁換 AI 模型：先有網頁上課的狀態檔
  assert.equal((await home.api('PATCH', `/api/lessons/${id}`, { teacher: { sourceId: 'claude' } })).status, 200);
  const before = events(dir);
  const say = () => new Promise((resolve) => {
    const child = home.h.start(['say', dir, '終端機打的字']);
    let stderr = '';
    child.stderr.on('data', (d) => (stderr += d));
    child.on('close', (status) => resolve({ status, stderr }));
  });
  const file = path.join(dir, 'home.json');
  const takeOver = () => fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), takenOver: true }));
  assert.deepEqual(await whileWaiting(dir, say, takeOver), { status: 1, stderr: '這堂課已經被網頁接手，請在首頁繼續上課\n' });
  assert.deepEqual(events(dir), before);
}));
