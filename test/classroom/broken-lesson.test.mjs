// 存檔壞掉、資料夾不能寫：說得出原因，不影響別堂課，修好就能接著上。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import { sendTurn, until } from '../helpers.mjs';
import { attach, closeBrowser, withHome } from '../home-helpers.mjs';
import { plainTurn } from '../fake-teacher.mjs';
import { edit, homeFile, post, terminalLesson } from './saved-lesson-helpers.mjs';

after(closeBrowser);

// ---- X5 存檔壞掉 ----
const BROKEN = '存檔讀不出來，可能壞了。執行 npm start 的終端機裡寫了是哪一個檔。';

test('X5 存檔少了欄位、不是 JSON：回 500，終端機說得出是哪個檔；課程頁顯示原因，不一直重連', () => withHome({}, async (home) => {
  const id = await home.start('季風');
  await home.whenStatus(id, 'ready');
  const teachers = path.join(home.h.home, 'teachers.json');
  const files = [
    [homeFile(home, id), (text) => { const h = JSON.parse(text); delete h.phase; return JSON.stringify(h); }],
    [teachers, (text) => { const t = JSON.parse(text); delete t.sources; return JSON.stringify(t); }],
    [homeFile(home, id), () => '{壞掉'], [path.join(home.lessonDir(id), 'events.jsonl'), () => '壞掉\n'],
      [path.join(home.lessonDir(id), 'lesson.json'), () => '{"format":2}'],
  ];
  for (const [file, damage] of files) {
    const good = fs.readFileSync(file, 'utf8');
    fs.writeFileSync(file, damage(good));
    const before = home.run.output().length;
    for (const target of [`/api/lessons/${id}`, `/api/lessons/${id}/stream`]) {
      const res = await home.api('GET', target);
      assert.deepEqual([res.status, res.json?.error.code], [500, 'broken_file'], `${path.basename(file)} ${target}`);
      assert.ok(!res.text.includes(home.h.home), '回應沒有電腦上的路徑');
    }
    await until(() => home.run.output().slice(before).includes(file), `說出 ${file}`);
    const page = await home.page(`/lessons/${id}`);
    await page.getByText(BROKEN).waitFor();
    let streams = 0;
    page.on('request', (r) => { if (r.url().includes('/stream')) streams += 1; });
    await new Promise((r) => setTimeout(r, 1500));
    assert.equal(streams, 0, '沒有再連');
    await page.context().close();
    fs.writeFileSync(file, good);
  }
  assert.equal((await home.api('POST', '/api/teachers', { kind: 3 })).json.error.code, 'invalid', '送錯資料照樣是 400');
}));

// ---- Y2 ----
test('Y2 開課時同一份教材送兩次只算一份；途中失敗不留下課，教材還能再用', { skip: process.getuid?.() === 0 && 'root 什麼都搬得動' }, () => withHome({}, async (home) => {
  const one = attach(home, { kind: 'text', name: '一.txt', text: '第一份' });
  const id = await home.start('季風', { materialIds: [one, one] });
  assert.deepEqual((await home.whenStatus(id, 'ready')).materials.map((m) => m.name), ['一.txt']);

  const ids = [attach(home, { kind: 'text', name: '二.txt', text: '第二份' }), attach(home, { kind: 'text', name: '三.txt', text: '第三份' })];
  const stuck = path.join(home.h.home, 'materials', ids[1]);
  fs.chmodSync(stuck, 0o500);
  const body = { topic: '洋流', mode: 'topic', materialIds: ids };
  assert.equal((await home.api('POST', '/api/lessons', body)).status, 500);
  assert.deepEqual((await home.api('GET', '/api/lessons')).json.lessons.map((l) => l.id), [id]);
  fs.chmodSync(stuck, 0o700);
  const again = await home.api('POST', '/api/lessons', body);
  assert.equal(again.status, 201);
  assert.equal((await home.whenStatus(again.json.id, 'ready')).materials.length, 2);
}));

test('X5b 老師寫到一半時狀態檔壞了：首頁還在，其他課照常；修好之後重新啟動接得回來', () => withHome({}, async (home) => {
  const id = await home.start('季風');
  await home.whenStatus(id, 'ready');
  const file = homeFile(home, id);
  const good = fs.readFileSync(file, 'utf8');
  home.teacher.handlers.turn = async (call) => {
    fs.writeFileSync(file, '{壞掉');
    await home.teacher.defaults.turn(call);
  };
  await post(home, id, { kind: 'ask', type: 'chat', text: '為什麼' });
  await until(() => home.run.output().includes(file), '終端機說出是哪個檔');
  delete home.teacher.handlers.turn;
  await home.whenStatus(await home.start('洋流'), 'ready');
  await home.restart('SIGTERM', () => fs.writeFileSync(file, good));
  assert.equal((await home.lesson(id)).title, '季風');
}));

test('X5c 狀態檔少了可以沒有的欄位：一樣打得開、接著上', () => withHome({}, async (home) => {
  const id = await home.start('季風');
  await home.whenStatus(id, 'ready');
  edit(homeFile(home, id), ({ unconfirmed: _new, ...old }) => old);
  assert.equal((await home.lesson(id)).status, 'ready');
  assert.equal((await post(home, id, { kind: 'answer', turn: 1, optionIndex: 0 })).status, 200);
  assert.equal((await home.whenStatus(id, 'ready')).turns, 2);
}));

test('X5d 狀態檔壞了：終端機子命令說得出是哪個檔；首頁清單照常，終端機寫出是哪個檔、不重複', () => withHome({}, async (home) => {
  const id = await home.start('季風');
  await home.whenStatus(id, 'ready');
  const file = homeFile(home, id);
  fs.writeFileSync(file, '{壞掉');
  for (const args of [['export', home.lessonDir(id)], ['end', home.lessonDir(id)], ['say', home.lessonDir(id), '嗨']]) {
    const r = home.h.run(args);
    assert.deepEqual([r.status, r.stdout], [1, ''], args[0]);
    assert.ok(r.stderr.includes(file) && !/\n +at /.test(r.stderr), r.stderr);
  }
  const before = home.run.output().length;
  for (let i = 0; i < 3; i++) assert.equal((await home.api('GET', '/api/lessons')).json.unreadable, 1);
  assert.equal(home.run.output().slice(before).split(file).length - 1, 1);
}));

test('X5e 課堂紀錄最後一行寫到一半：打得開，從網頁或終端機再寫也不會壞', () => withHome({}, async (home) => {
  const { dir, id } = terminalLesson(home);
  for (const name of ['events.jsonl', 'commands.jsonl']) fs.appendFileSync(path.join(dir, name), '{"seq":99,"na');
  assert.equal((await home.lesson(id)).status, 'ready');
  assert.equal((await post(home, id, { kind: 'ask', type: 'chat', text: '從網頁問' })).status, 200);
  assert.equal((await home.whenStatus(id, 'ready')).turns, 2);
  for (const name of ['events.jsonl', 'commands.jsonl']) fs.appendFileSync(path.join(dir, name), '{"seq":99,"na');
  assert.equal(home.h.run(['say', dir, '從終端機問']).status, 0);
  sendTurn(home.h, dir, plainTurn(3));
  assert.equal((await home.lesson(id)).turns, 3);
}));

test('X5f 老師寫到一半時課程資料夾不能寫了：不會停在「正在寫」，恢復之後可以重試', { skip: process.getuid?.() === 0 && 'root 什麼都寫得進去' }, () => withHome({}, async (home) => {
  const id = await home.start('季風');
  await home.whenStatus(id, 'ready');
  const dir = home.lessonDir(id);
  home.teacher.handlers.turn = async (call) => {
    fs.chmodSync(dir, 0o500);
    await home.teacher.defaults.turn(call);
  };
  await post(home, id, { kind: 'ask', type: 'chat', text: '為什麼' });
  const stopped = await home.whenStatus(id, 'interrupted');
  assert.equal(stopped.error.code, 'crashed');
  fs.chmodSync(dir, 0o700);
  delete home.teacher.handlers.turn;
  assert.equal((await post(home, id, { kind: 'retry' })).status, 200);
  assert.deepEqual([(await home.whenStatus(id, 'ready')).turns, (await home.lesson(id)).error], [2, null]);
}));
