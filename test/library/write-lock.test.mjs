// 等寫入鎖的時候，課被另一邊拿去上了：T50。
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import { events, gate, newLesson, sendTurn, sleep, tempDir, until } from '../helpers.mjs';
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
/** 登記成這堂課的白板 server；port 是 null 代表還在準備網頁。 */
const markTerminal = (dir, pid, port = 1) =>
  fs.writeFileSync(path.join(dir, 'server.json'), JSON.stringify({ port, pid, startedAt: new Date().toISOString() }));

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

const IN_TERMINAL = { code: 'terminal', message: '這堂課正在終端機上課' };
const LESSON_FILES = ['events.jsonl', 'commands.jsonl', 'lesson.json', 'blueprint.md'];
const allOf = (dir) => LESSON_FILES.map((f) => read(dir, f));

test('T50 等鎖時課在終端機打開了：換講話的老師、改課名、發問、作答、結束都被拒絕，課沒有被改', () => withHome({}, async (home) => {
  const pid = fakeWhiteboard();
  const patch = (body) => (id) => home.api('PATCH', `/api/lessons/${id}`, body);
  const event = (body) => (id) => home.api('POST', `/api/lessons/${id}/events`, body);
  for (const [name, send] of [
    ['換老師', patch({ tutor: 'fixer' })],
    ['改課名', patch({ title: '新的名字' })],
    ['發問', event({ kind: 'ask', type: 'chat', text: '為什麼？' })],
    ['作答', event({ kind: 'answer', turn: 1, optionIndex: 0 })],
    ['結束', event({ kind: 'end' })],
  ]) {
    const { dir, id } = terminalLesson(home, `網頁寫入 ${name}`);
    const before = allOf(dir);
    const res = await whileWaiting(dir, () => send(id), () => markTerminal(dir, pid));
    assert.deepEqual([res.status, res.json.error], [409, IN_TERMINAL], name);
    assert.deepEqual(allOf(dir), before, name);
  }
}));

test('T50 接手等鎖時：還是原本那個白板 server 就接手；它關了、終端機又開了一個新的就拒絕，新的照常上課', () => withHome({}, async (home) => {
  const takeOver = (id) => () => home.api('POST', `/api/lessons/${id}/takeover`, {});
  const same = terminalLesson(home, '同一個');
  markTerminal(same.dir, fakeWhiteboard());
  assert.equal((await whileWaiting(same.dir, takeOver(same.id), () => {})).status, 200);
  assert.equal((await home.lesson(same.id)).takenOver, true);

  const [old, next] = [fakeWhiteboard(), fakeWhiteboard()];
  for (const [title, port, status] of [['又開了一個', 1, 'terminal'], ['又開了一個，還在準備網頁', null, 'ready']]) {
    const again = terminalLesson(home, title);
    markTerminal(again.dir, old);
    const res = await whileWaiting(again.dir, takeOver(again.id), () => markTerminal(again.dir, next, port));
    assert.deepEqual([res.status, res.json.error], [409, IN_TERMINAL], title);
    const lesson = await home.lesson(again.id);
    assert.deepEqual([lesson.status, lesson.takenOver], [status, false], title);
    process.kill(next, 0); // 沒有被停掉
  }

  const closed = terminalLesson(home, '自己關了');
  markTerminal(closed.dir, old);
  const close = () => fs.rmSync(path.join(closed.dir, 'server.json'));
  assert.equal((await whileWaiting(closed.dir, takeOver(closed.id), close)).status, 200);
  assert.equal((await home.lesson(closed.id)).status, 'ready');
}));

test('T50 老師等鎖要存教案、存指令時課在終端機打開了：什麼都不寫，老師停下來；終端機關掉後可以重試', () => withHome({}, async (home) => {
  const pid = fakeWhiteboard();
  for (const step of ['plan', 'turn']) {
    const hold = gate();
    home.teacher.handlers[step] = async (call) => {
      await hold.wait();
      await home.teacher.defaults[step](call);
    };
    const id = await home.start('季風');
    const dir = home.lessonDir(id);
    await until(() => home.teacher.of(step).length > 0, `${step} 開始了`);
    const files = () => ['commands.jsonl', 'blueprint.md'].map((f) => fs.existsSync(path.join(dir, f)) && read(dir, f));
    const before = files();
    const lock = path.join(dir, '.lock');
    fs.writeFileSync(lock, JSON.stringify({ pid: process.pid, at: new Date().toISOString() }), { flag: 'wx' });
    hold.open();
    await home.teacher.of(step).at(-1).closed; // 寫完了，正在等鎖
    markTerminal(dir, pid);
    fs.rmSync(lock);
    await until(() => !['preparing', 'writing'].includes(JSON.parse(read(dir, 'home.json')).phase), '老師停下來');
    assert.deepEqual(files(), before, step);
    assert.equal((await home.lesson(id)).status, 'terminal');
    fs.rmSync(path.join(dir, 'server.json'));
    const stopped = await home.lesson(id);
    assert.deepEqual([stopped.status, stopped.error.code], ['not_ready', 'stopped'], step);
    delete home.teacher.handlers[step];
    assert.equal((await home.api('POST', `/api/lessons/${id}/events`, { kind: 'retry' })).status, 200);
    await home.whenStatus(id, 'ready');
    home.teacher.calls.length = 0;
  }
}));

test('T50 老師寫的時候課在終端機打開了，停下來的原因又存不進狀態檔：首頁還在，都好了之後可以重試', () => withHome({}, async (home) => {
  const hold = gate();
  home.teacher.handlers.turn = async (call) => {
    await hold.wait();
    await home.teacher.defaults.turn(call);
  };
  const id = await home.start('季風');
  const dir = home.lessonDir(id);
  await until(() => home.teacher.of('turn').length > 0, '開始寫了');
  markTerminal(dir, fakeWhiteboard());
  const blocked = path.join(dir, `home.json.tmp-${home.run.child.pid}`); // 存檔會先寫這個檔，換成資料夾就寫不進去
  fs.mkdirSync(blocked);
  hold.open();
  await until(() => home.run.output().includes('記不下停下來的原因'), '說出存不進去');
  assert.doesNotMatch(home.run.output(), /上課流程出錯/);
  assert.equal((await home.lesson(id)).status, 'terminal');
  fs.rmdirSync(blocked);
  fs.rmSync(path.join(dir, 'server.json'));
  delete home.teacher.handlers.turn;
  assert.equal((await home.api('POST', `/api/lessons/${id}/events`, { kind: 'retry' })).status, 200);
  await home.whenStatus(id, 'ready');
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
