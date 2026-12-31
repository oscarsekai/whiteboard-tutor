// 課程紀錄的 API：讀不出來的課、刪除、移回、永久刪除：T56、T59、T70–T73、T103。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { commands, newLesson, sendTurn, sleep, write } from '../helpers.mjs';
import { openUpdates, withHome } from '../home-helpers.mjs';
import { plainTurn, until } from '../fake-teacher.mjs';
import { fakeImageService } from '../fake-image.mjs';

const post = (home, id, event) => home.api('POST', `/api/lessons/${id}/events`, event);
const listed = async (home, query = '') => (await home.api('GET', `/api/lessons${query}`)).json;
const ids = async (home, query) => (await listed(home, query)).lessons.map((l) => l.id);
const remove = async (home, id) => assert.equal((await home.api('DELETE', `/api/lessons/${id}`)).status, 204);
/** 清單上的刪除時間；不在最近刪除時隨便給一個。 */
const deletedAt = async (home, id) =>
  (await listed(home, '?trash=1')).lessons.find((l) => l.id === id)?.deletedAt ?? '2026-01-01T00:00:00.000Z';
const restore = async (home, id, at) => home.api('POST', `/api/lessons/${id}/restore`, { deletedAt: at ?? await deletedAt(home, id) });
const purge = async (home, id, at) => home.api(
  'DELETE', `/api/trash/${id}?deletedAt=${encodeURIComponent(at ?? await deletedAt(home, id))}`,
);
/** 在終端機開一堂課，上完第一回合。 */
const past = (home, title) => {
  const dir = newLesson(home.h, title);
  sendTurn(home.h, dir, plainTurn(1));
  return { dir, id: path.basename(dir) };
};
/** 資料夾裡每個檔案的位置、內容與修改時間。 */
const contents = (dir) => fs.readdirSync(dir, { recursive: true, encoding: 'utf8' })
  .filter((f) => fs.statSync(path.join(dir, f)).isFile()).sort()
  .map((f) => [f, fs.readFileSync(path.join(dir, f), 'base64'), fs.statSync(path.join(dir, f)).mtimeMs]);

test('T56 上課時間：事件間隔 1 分鐘與 20 分鐘的課是 6 分鐘', () => withHome({}, async (home) => {
  const { dir, id } = past(home, '黑洞');
  const began = Date.parse('2026-12-01T10:00:00.000Z');
  const log = [0, 1, 21].map((minutes, i) => ({
    seq: i + 1, timestamp: new Date(began + minutes * 60_000).toISOString(), turn: 0, name: i ? 'learner_said' : 'session_started',
    ...(i ? { type: 'chat', text: '問' } : {}),
  }));
  fs.writeFileSync(path.join(dir, 'events.jsonl'), log.map((e) => `${JSON.stringify(e)}\n`).join(''));
  const l = (await listed(home)).lessons.find((x) => x.id === id);
  assert.deepEqual([l.minutes, l.mode], [6, 'topic']);
}));

test('T59 有壞掉的課程資料夾：其他課照常列出，並說有幾堂讀不出來', () => withHome({}, async (home) => {
  const { id } = past(home, '好的課');
  const broken = (name, files) => {
    const dir = path.join(home.h.home, 'lessons', name);
    fs.mkdirSync(dir);
    for (const [f, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, f), text);
  };
  broken('broken-json', { 'lesson.json': '{ 寫到一半' });
  assert.deepEqual([await ids(home), (await listed(home)).unreadable], [[id], 1]);
  broken('no-lesson', {});
  broken('bad-date', { 'lesson.json': JSON.stringify({ title: '日期壞了', mode: 'topic', createdAt: '不是日期' }) });
  fs.symlinkSync('/does/not/exist', path.join(home.h.home, 'lessons', 'dangling'));
  assert.deepEqual([await ids(home), (await listed(home)).unreadable], [[id], 3], '連不到東西的連結不是課程資料夾');
}));

test('T70、T71 刪除：從清單消失、出現在最近刪除；移回之後內容不變，可以接著上', () => withHome({}, async (home) => {
  const { dir, id } = past(home, '黑洞');
  const before = contents(dir);
  await remove(home, id);
  assert.deepEqual([await ids(home), await ids(home, '?trash=1')], [[], [id]]);
  assert.ok(Date.now() - Date.parse((await listed(home, '?trash=1')).lessons[0].deletedAt) < 10_000);
  assert.equal((await home.api('GET', `/api/lessons/${id}`)).status, 404);
  const back = await restore(home, id);
  assert.deepEqual([back.status, back.json.id, back.json.title, back.json.status], [200, id, '黑洞', 'ready']);
  assert.deepEqual([await ids(home), await ids(home, '?trash=1')], [[id], []]);
  assert.deepEqual(contents(dir), before);
  assert.deepEqual([(await restore(home, id)).status, (await restore(home, '..')).status], [404, 404]);
  assert.equal((await post(home, id, { kind: 'answer', turn: 1, optionIndex: 0 })).status, 200);
  assert.equal((await home.whenStatus(id, 'ready')).turns, 2);
}));

test('T71b 刪除之後又開了同名的課：移回時兩堂都在，最近刪除裡同名的也分得開', () => withHome({}, async (home) => {
  const first = past(home, '黑洞');
  await remove(home, first.id);
  const second = past(home, '黑洞');
  assert.equal(second.id, first.id, '資料夾名稱空出來就會再用');
  sendTurn(home.h, second.dir, plainTurn(2));
  await remove(home, second.id);
  assert.equal((await listed(home, '?trash=1')).lessons.length, 2);
  const third = past(home, '黑洞');
  const back = await restore(home, first.id);
  assert.notEqual(back.json.id, third.id);
  assert.deepEqual([back.json.turns, (await ids(home)).sort()], [1, [third.id, back.json.id].sort()]);
}));

test('T71c 刪除時開著的頁面：說已經刪掉；移回後重新打開的頁面照常收得到新的內容', () => withHome({}, async (home) => {
  const { dir, id } = past(home, '黑洞');
  const old = openUpdates(home, id);
  await until(() => old.updates.some((u) => u.type === 'state'), '接上推送');
  await remove(home, id);
  await until(() => old.updates.some((u) => u.type === 'gone'), '說已經刪掉');
  await sleep(1500); // 等 server 看過一次開著的課（每秒一次）
  await restore(home, id);
  const now = openUpdates(home, id);
  await until(() => now.updates.some((u) => u.type === 'state'), '重新打開');
  old.close();
  await sleep(300);
  sendTurn(home.h, dir, plainTurn(2));
  await until(() => now.updates.filter((u) => u.type === 'command').length === 6, '終端機新寫的也收得到');
  now.close();
}));

test('T72 刪除正在寫的課：老師程序結束，之後沒有再寫入任何檔案；畫到一半的插圖也不寫', async () => {
  const pictures = await fakeImageService({ delay: 1500 });
  const picture = { do: 'show', id: 'pic', as: 'picture', describe: 'A sketch', caption: '圖', board: 'board' };
  try {
    await withHome({ env: { WHITEBOARD_TUTOR_IMAGE_ENDPOINT: pictures.url, GEMINI_API_KEY: 'test-key' }, teacher: { async turn(call) {
      call.linger();
      for (let n = 1; ; n++) {
        call.commands([write(`t${n}`, `<p>第 ${n} 塊</p>`, 'board', '白板'), ...(n === 1 ? [picture] : [])]);
        if (await Promise.race([call.closed.then(() => true), sleep(50)])) return;
      }
    } } }, async (home) => {
      const id = await home.start('季風');
      await until(
        () => fs.existsSync(path.join(home.lessonDir(id), 'commands.jsonl')) && commands(home.lessonDir(id)).length > 3
          && pictures.requests.length === 1,
        '寫到一半，也在畫圖',
      );
      await remove(home, id);
      assert.deepEqual(home.teacher.running(), []);
      const after = contents(home.h.home);
      await sleep(2500);
      assert.deepEqual(contents(home.h.home), after);
      assert.ok(!fs.existsSync(home.lessonDir(id)));
      assert.equal((await restore(home, id)).json.status, 'interrupted');
    });
  } finally {
    await pictures.close();
  }
});

test('T73 刪除時正在備課、寫回合、收尾、排隊的課移回：沒準備好、中斷、上完了，都可以重試', async () => {
  let stuck = true;
  const stuckAt = (name) => async (call) => {
    if (!stuck) return home0.teacher.defaults[name](call);
    if (name !== 'plan') call.commands([write(`half-${name}`, '<p>寫到一半</p>', 'board', '白板')]);
    await call.closed;
  };
  let home0;
  await withHome({ teacher: {
    plan: (call) => (call.prompt.includes('課名：備課的') ? stuckAt('plan')(call) : home0.teacher.defaults.plan(call)),
    turn: (call) => (call.prompt.includes('課名：寫回合的') ? stuckAt('turn')(call) : home0.teacher.defaults.turn(call)),
    final: stuckAt('final'),
  } }, async (home) => {
    home0 = home;
    const closing = await home.start('收尾的');
    await home.whenStatus(closing, 'ready');
    await post(home, closing, { kind: 'end' });
    await until(() => home.teacher.of('final').length === 1, '收尾中');
    await remove(home, closing);
    const planning = await home.start('備課的');
    const writing = await home.start('寫回合的');
    await home.whenStatus(writing, 'writing');
    await until(() => home.teacher.of('plan').some((c) => c.prompt.includes('課名：備課的')), '備課中');
    const queued = await home.start('排隊的');
    assert.equal((await home.lesson(queued)).queued, true);
    for (const id of [queued, planning, writing]) await remove(home, id);
    assert.deepEqual(home.teacher.running(), []);
    const expected = [[planning, 'not_ready'], [writing, 'interrupted'], [closing, 'done'], [queued, 'not_ready']];
    for (const [id, status] of expected) assert.equal((await restore(home, id)).json.status, status);
    assert.equal((await home.lesson(closing)).closeFailed, true);
    stuck = false;
    for (const [id] of expected) assert.equal((await post(home, id, { kind: 'retry' })).status, 200);
    for (const [id, status] of expected) await home.whenStatus(id, status === 'done' ? 'done' : 'ready');
    assert.equal((await until(async () => { const l = await home.lesson(closing); return !l.closeFailed && l; }, '收尾寫好')).status, 'done');
  });
});

test('T103b 舊的清單不會動到另一堂同名的課：刪除時間對不上就說找不到', () => withHome({}, async (home) => {
  const { id } = past(home, '黑洞');
  await remove(home, id);
  const old = await deletedAt(home, id);
  await purge(home, id);
  past(home, '黑洞');
  await sleep(5);
  await remove(home, id);
  assert.deepEqual(
    [(await purge(home, id, old)).json.error.code, (await restore(home, id, old)).json.error.code], ['not_found', 'not_found'],
  );
  assert.deepEqual(
    [(await home.api('DELETE', `/api/trash/${id}`)).status, (await home.api('POST', `/api/lessons/${id}/restore`, {})).status],
    [400, 400], '沒帶刪除時間',
  );
  assert.deepEqual(await ids(home, '?trash=1'), [id]);
}));

test('T103 永久刪除：只刪得掉最近刪除裡的，刪了資料夾就不存在', () => withHome({}, async (home) => {
  const [gone, kept] = [past(home, '黑洞'), past(home, '彩虹')];
  assert.equal((await purge(home, gone.id)).json.error.code, 'not_found', '還沒刪除的課不能直接永久刪除');
  await remove(home, gone.id);
  assert.equal((await purge(home, gone.id)).status, 204);
  assert.deepEqual(fs.readdirSync(path.join(home.h.home, 'trash')), []);
  assert.deepEqual([await ids(home), await ids(home, '?trash=1')], [[kept.id], []]);
  for (const id of [
    gone.id, '..', '%2E%2E%2Flessons', encodeURIComponent(`../lessons/${kept.id}`),
  ]) assert.equal((await purge(home, id)).status, 404, id);
  assert.ok(fs.existsSync(kept.dir));
}));
