// 讀回自己的存檔：多了、少了、壞了的時候。T22、T41、T51。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fakeImageService } from '../fake-image.mjs';
import { choices, makeHome, newLesson, sendTurn, until, write } from '../helpers.mjs';
import { plainTurn } from '../fake-teacher.mjs';
import { withHome } from '../home-helpers.mjs';
import { startServer } from '../server-helpers.mjs';

const lessonWith = (home, title) => {
  const dir = newLesson(home.h, title);
  sendTurn(home.h, dir, plainTurn(1));
  return { dir, id: path.basename(dir) };
};
const listed = async (home) => {
  const { lessons, unreadable } = (await home.api('GET', '/api/lessons')).json;
  return { titles: lessons.map((l) => l.title).sort(), unreadable };
};
/** 改一個檔，回傳改好的內容。 */
function edit(file, change) {
  const text = change(fs.readFileSync(file, 'utf8'));
  fs.writeFileSync(file, text);
  return text;
}
const json = (change) => (text) => JSON.stringify(change(JSON.parse(text)));
/** 改第一行，其他行照舊。 */
const firstLine = (change) => (text) => [json(change)(text.split('\n')[0]), ...text.split('\n').slice(1)].join('\n');

test('T22 存檔少了用不到的欄位、多了不認得的欄位：一樣打得開、接得下去，寫回去時不認得的還在', () => withHome({}, async (home) => {
  const { dir, id } = lessonWith(home, '舊的課');
  const trimmed = ({ id: _id, sources: _sources, input: _input, tone: _tone, ...rest }) => ({ ...rest, later: { a: 1 } });
  edit(path.join(dir, 'lesson.json'), json(trimmed));
  const command = edit(path.join(dir, 'commands.jsonl'), firstLine((c) => ({ ...c, later: true })));
  const event = edit(path.join(dir, 'events.jsonl'), firstLine((e) => ({ ...e, later: [1] })));
  assert.deepEqual(await listed(home), { titles: ['舊的課'], unreadable: 0 });
  assert.equal((await home.lesson(id)).status, 'ready');
  assert.equal((await home.api('PATCH', `/api/lessons/${id}`, { title: '新的名字' })).status, 200);
  assert.equal((await home.api('POST', `/api/lessons/${id}/events`, { kind: 'answer', turn: 1, optionIndex: 0 })).status, 200);
  assert.equal((await home.whenStatus(id, 'ready')).turns, 2);
  const head = JSON.parse(fs.readFileSync(path.join(dir, 'lesson.json'), 'utf8'));
  assert.deepEqual([head.title, head.later], ['新的名字', { a: 1 }]);
  assert.ok(fs.readFileSync(path.join(dir, 'commands.jsonl'), 'utf8').startsWith(command), '原本的指令一個字都沒變');
  assert.ok(fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8').startsWith(event), '原本的事件一個字都沒變');
}));

test('T22 還不能選老師時開的課，存檔裡沒有老師：列得出來，由預設的老師接著上，終端機也打得開，存檔不補老師', () => withHome({}, async (home) => {
  const { dir, id } = lessonWith(home, '沒有老師的課');
  const file = path.join(dir, 'lesson.json');
  edit(file, json(({ tutor: _tutor, ...rest }) => rest));
  assert.deepEqual(await listed(home), { titles: ['沒有老師的課'], unreadable: 0 });
  assert.equal((await home.lesson(id)).tutor, 'steady');
  const { status, stderr } = home.h.run(['say', dir, '繼續']);
  assert.deepEqual([status, stderr], [0, '']);
  const server = await startServer(home.h, dir);
  try {
    assert.equal((await (await fetch(new URL('/lesson', server.url))).json()).head.tutor, 'steady');
  } finally {
    await server.stop();
  }
  assert.equal((await home.api('PATCH', `/api/lessons/${id}`, { title: '新的名字' })).status, 200);
  assert.equal('tutor' in JSON.parse(fs.readFileSync(file, 'utf8')), false);
}));

test('T22 送出時收得下的指令，存下之後都讀得回來：標記的 with 寫成陣列', () => {
  const h = makeHome();
  const dir = newLesson(h);
  const marked = { do: 'mark', on: 'a', words: '重點', with: ['marker'], color: 'yellow' };
  sendTurn(h, dir, [write('a', '<p>重點</p>', 'board', '白板'), marked, choices()]);
  const { status, stderr } = h.run(['say', dir, '繼續']);
  assert.deepEqual([status, stderr], [0, '']);
});

test('T22 紀錄裡有不認得的指令與事件：略過它，課照樣打得開', () => {
  const h = makeHome();
  const dir = newLesson(h);
  sendTurn(h, dir, plainTurn(1));
  const odd = { do: 'dance', turn: 1, n: 3, closing: false, words: 5 };
  fs.appendFileSync(path.join(dir, 'commands.jsonl'), `${JSON.stringify(odd)}\n`);
  const waved = { seq: 2, timestamp: new Date().toISOString(), turn: 1, name: 'waved' };
  fs.appendFileSync(path.join(dir, 'events.jsonl'), `${JSON.stringify(waved)}\n`);
  const { status, stdout, stderr } = h.run(['say', dir, '繼續']);
  assert.deepEqual([status, stdout, stderr], [0, '{"seq":3}\n', '']);
});

test('T22 課名、指令、事件的型別不對：列表算進讀不出來的、別堂照常，打開時說讀不出來，檔案不被改寫', () => withHome({}, async (home) => {
  lessonWith(home, '好的課');
  const damages = [
    ['lesson.json', json((h) => ({ ...h, title: 5 }))],
    ['commands.jsonl', firstLine((c) => ({ ...c, turn: '1' }))], ['commands.jsonl', firstLine((c) => ({ ...c, words: 7 }))],
    ['events.jsonl', firstLine((e) => ({ ...e, name: null }))],
  ];
  for (const [i, [name, damage]] of damages.entries()) {
    const { dir, id } = lessonWith(home, `壞的課 ${i}`);
    const file = path.join(dir, name);
    const damaged = edit(file, damage);
    const { titles, unreadable } = await listed(home);
    assert.deepEqual([titles, unreadable], [['好的課'], i + 1], name);
    const res = await home.api('GET', `/api/lessons/${id}`);
    assert.deepEqual([res.status, res.json.error.code], [500, 'broken_file'], name);
    await until(() => home.run.output().includes(`存檔讀不出來：${file}`), '終端機說出是哪個檔');
    const { status, stdout, stderr } = home.h.run(['say', dir, '終端機打的字']);
    assert.deepEqual([status, stdout], [1, ''], name);
    assert.ok(stderr.startsWith(`存檔讀不出來：${file}\n`), stderr);
    assert.equal(fs.readFileSync(file, 'utf8'), damaged);
  }
}));

test('T41 壞掉的檔、不支援的舊格式：列表與打開時的說明照舊，檔案不被改寫', () => withHome({}, async (home) => {
  lessonWith(home, '好的課');
  const cases = [
    ['lesson.json', () => '{壞掉', 500, 'broken_file'], ['commands.jsonl', () => '壞掉\n', 500, 'broken_file'],
    ['events.jsonl', () => '壞掉\n', 500, 'broken_file'],
    ['lesson.json', json(({ format: _format, ...rest }) => rest), 409, 'unsupported_format'],
    ['lesson.json', json((h) => ({ ...h, format: 1 })), 409, 'unsupported_format'],
  ];
  for (const [i, [name, damage, status, code]] of cases.entries()) {
    const { dir, id } = lessonWith(home, `壞的課 ${i}`);
    const file = path.join(dir, name);
    const damaged = edit(file, damage);
    assert.deepEqual(await listed(home), { titles: ['好的課'], unreadable: i + 1 }, name);
    const res = await home.api('GET', `/api/lessons/${id}`);
    assert.deepEqual([res.status, res.json.error.code], [status, code], name);
    const terminal = home.h.run(['say', dir, '終端機打的字']);
    assert.equal(terminal.status, 1);
    if (status === 409) assert.equal(terminal.stderr, '這堂課的格式不支援\n');
    else assert.ok(terminal.stderr.startsWith(`存檔讀不出來：${file}\n`), terminal.stderr);
    assert.equal(fs.readFileSync(file, 'utf8'), damaged);
  }
}));

test('T51 偏好設定壞掉：整份當成沒選過；只有一項不對時另一項照用', () => withHome({}, async (home) => {
  const file = path.join(home.h.home, 'preferences.json');
  const chosen = async () => {
    const { tutor, language } = (await home.api('GET', '/api/preferences')).json;
    return [tutor, language];
  };
  for (const text of ['{壞掉', 'null', '3', '{}']) {
    fs.writeFileSync(file, text);
    assert.deepEqual(await chosen(), ['steady', null], text);
  }
  fs.writeFileSync(file, '{"tutor":5,"language":"en"}');
  assert.deepEqual(await chosen(), ['steady', 'en']);
  fs.writeFileSync(file, '{"tutor":"fixer","language":"xx","later":1}');
  assert.deepEqual(await chosen(), ['fixer', null]);
  assert.equal((await home.api('PUT', '/api/preferences', { language: 'en' })).status, 200);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { tutor: 'fixer', language: 'en', later: 1 });
}));

test('接手的標記不是布林：照真假值看，算接手的終端機就不能寫', () => {
  const h = makeHome();
  const dir = newLesson(h, '接手的標記');
  const said = (takenOver) => {
    fs.writeFileSync(path.join(dir, 'home.json'), JSON.stringify({ takenOver, phase: 'ready' }));
    const { status, stderr } = h.run(['say', dir, '終端機打的字']);
    return [status, stderr];
  };
  for (const value of ['yes', 1, {}]) assert.deepEqual(said(value), [1, '這堂課已經被網頁接手，請在首頁繼續上課\n'], JSON.stringify(value));
  for (const value of [undefined, null, 0, '', false]) assert.deepEqual(said(value), [0, ''], JSON.stringify(value));
  fs.writeFileSync(path.join(dir, 'home.json'), JSON.stringify({ phase: 'writing', writerPid: process.pid }));
  assert.equal(h.run(['say', dir, '終端機打的字']).stderr, '網頁那邊的老師正在寫這堂課，等它寫完再試\n', '沒有這個欄位也照樣查別的');
});

test('T51 登記檔壞掉：當成沒有，課照樣打得開，stop 成功，首頁重開得起來', () => withHome({}, async (home) => {
  const { dir, id } = lessonWith(home, '登記檔壞掉');
  const file = path.join(dir, 'server.json');
  for (const text of ['{壞掉', '{}', '{"pid":"9","port":"x"}', '{"pid":-1,"port":80}']) {
    fs.writeFileSync(file, text);
    const lesson = await home.lesson(id);
    assert.deepEqual([lesson.status, lesson.terminalUrl], ['ready', null], text);
    const { status, stdout, stderr } = home.h.run(['stop', dir]);
    assert.deepEqual([status, stdout, stderr], [0, '', ''], text);
  }
  const runs = path.join(home.h.home, 'runs');
  await home.restart('SIGTERM', () => {
    fs.writeFileSync(path.join(home.h.home, 'home-server.json'), '{壞掉');
    fs.mkdirSync(runs, { recursive: true });
    fs.writeFileSync(path.join(runs, 'broken.json'), '{壞掉');
    fs.writeFileSync(path.join(runs, 'odd.json'), '{"pid":"1"}');
  });
  assert.equal((await home.lesson(id)).status, 'ready');
  assert.deepEqual(fs.readdirSync(runs), [], '留下的登記清掉了');
}));

test('T51 插圖狀態不是合法 JSON：說是哪個檔讀不出來，不會蓋掉它', () => withHome({}, async (home) => {
  const { dir, id } = lessonWith(home, '插圖狀態壞掉');
  const file = path.join(dir, 'assets.json');
  fs.writeFileSync(file, '{壞掉');
  const res = await home.api('GET', `/api/lessons/${id}/stream`);
  assert.deepEqual([res.status, res.json?.error.code], [500, 'broken_file']);
  const { status, stderr } = home.h.run(['export', dir]);
  assert.equal(status, 1);
  assert.ok(stderr.startsWith(`存檔讀不出來：${file}\n`), stderr);
  assert.equal(fs.readFileSync(file, 'utf8'), '{壞掉');
}));

test('插圖狀態裡看不懂的那幾張：不重畫、存檔後原樣留著，複習包照沒畫成顯示', async () => {
  const h = makeHome();
  const service = await fakeImageService();
  Object.assign(h.env, { WHITEBOARD_TUTOR_IMAGE_ENDPOINT: service.url, GEMINI_API_KEY: 'test-key' });
  const dir = newLesson(h, '看不懂的插圖');
  const picture = (id) => ({ do: 'show', id, board: 'board', as: 'picture', describe: id, caption: id });
  sendTurn(h, dir, [write('a', '<p>板書</p>', 'board', '白板'), picture('odd-file'), choices()]);
  sendTurn(h, dir, [picture('odd-reason'), choices()]);
  sendTurn(h, dir, [picture('new'), choices()]);
  fs.mkdirSync(path.join(dir, 'assets'));
  fs.writeFileSync(path.join(dir, 'assets', 'drawn.png'), '畫好的');
  const file = path.join(dir, 'assets.json');
  const odd = {
    'odd-file-t1': { status: 'ready', file: 5, later: 1 }, 'odd-reason-t2': { status: 'failed', reason: { code: 1 } },
    unused: { status: 'later' }, empty: null,
  };
  const drawn = { 'drawn-t0': { status: 'ready', file: 'drawn.png', reason: null } }; // 用不到的欄位不對，圖照樣有
  fs.writeFileSync(file, JSON.stringify({ ...odd, ...drawn }));
  const saved = () => JSON.parse(fs.readFileSync(file, 'utf8'));
  const server = await startServer(h, dir);
  try {
    await until(() => saved()['new-t3']?.status === 'ready', '新的那張畫好了');
  } finally {
    await server.stop();
    await service.close();
  }
  const { 'new-t3': _drawn, ...rest } = saved();
  assert.deepEqual(rest, { ...odd, ...drawn });
  assert.equal(service.requests.length, 1, '只畫新的那張');
  const review = fs.readFileSync(path.join(dir, 'review.html'), 'utf8');
  for (const key of Object.keys(odd)) assert.ok(review.includes(`"${key}":{"status":"failed"}`), key);
  assert.ok(review.includes(`"drawn-t0":{"status":"ready","src":"data:image/png;base64,${Buffer.from('畫好的').toString('base64')}"}`));
});
