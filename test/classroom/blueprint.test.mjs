// 教案與課程格式：下課前看得到哪幾段、不合格時重寫、複習包、不支援的課。首頁 server 的 HTTP，後面是假的 AI。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { choices, commands, plan, PLAN_PARTS, question, say, VALID_BLUEPRINT, write } from '../helpers.mjs';
import { asked, plainTurn, until } from '../fake-teacher.mjs';
import { attach, withHome } from '../home-helpers.mjs';
import { STATIC_SVG } from '../interactive-helpers.mjs';

const TITLES = Object.keys(PLAN_PARTS);
const post = (home, id, event) => home.api('POST', `/api/lessons/${id}/events`, event);
const planOf = async (home, id) => (await home.api('GET', `/api/lessons/${id}`)).json.blueprint;
const reviewOf = async (home, id) => (await home.api('GET', `/api/lessons/${id}/review`)).text;
const titlesIn = (text) => text.split('\n').filter((l) => l.startsWith('## ')).map((l) => l.slice(3));

/** 每一段放一個認得出來的記號，看哪幾段會送到畫面。 */
const MARKED = plan({
  學完能做到什麼: '看得懂快取（第一行）\n第二行的記號甲', 從哪個問題開始: '記號乙', 一路用的例子: '記號丙', 講解順序和配圖: '記號丁', 容易想錯的地方: '記號戊', 換個情境考你: '記號己',
  查證來源: 'https://example.com/docs\n講義.txt\n書上說的記號庚\n未上網查證', 完整解答: '記號辛',
});
const marksIn = (text) => [...'甲乙丙丁戊己庚辛'].filter((m) => text.includes(`記號${m}`)).join('');
const MARKS = '甲乙丙丁戊己庚辛';

test('設計 T43、T45、T46、T47 三種目的：下課前、下課後、再繼續上看得到哪幾段；下載的複習包跟畫面一樣', () =>
  withHome({ teacher: { plan: (call) => call.say(MARKED) } }, async (home) => {
  const seen = { topic: MARKS, homework: '甲乙丙丁戊己庚', exam: '' };
  for (const [mode, before] of Object.entries(seen)) {
    const id = await home.start(`課 ${mode}`, { mode, materialIds: [attach(home, { kind: 'text', name: '講義.txt', text: '內容' })] });
    await home.whenStatus(id, 'ready');
    const now = await planOf(home, id);
    assert.equal(marksIn(now), before, `${mode} 下課前`);
    if (mode !== 'exam') assert.deepEqual(titlesIn(now), TITLES, `${mode} 八個標題照順序`);
    if (mode === 'homework') assert.match(now, /## 完整解答\n\n下課後就看得到解答$/);
    if (mode === 'exam') assert.equal(now,
      '## 學完能做到什麼\n看得懂快取（第一行）\n\n## 查證來源\n- https://example.com/docs\n- 講義.txt\n- 未上網查證\n\n下課後就看得到完整教案');

    await post(home, id, { kind: 'end' });
    await home.whenStatus(id, 'done');
    assert.equal(await planOf(home, id), MARKED, `${mode} 下課後`);
    assert.equal(marksIn(await reviewOf(home, id)), MARKS, `${mode} 下課後的複習包`);

    await post(home, id, { kind: 'reopen' });
    assert.equal(marksIn(await planOf(home, id)), before, `${mode} 按了再繼續上`);
    await post(home, id, { kind: 'ask', type: 'chat', text: '再講一次' });
    await home.whenStatus(id, 'ready');
    assert.equal(marksIn(await planOf(home, id)), before, `${mode} 又上了一回合`);
  }
}));

test('設計 T47 網頁開的解題課、準備考試的課還沒下課就在終端機匯出：複習包跟畫面一樣沒有答案', () => withHome({ teacher: { plan: (call) => call.say(MARKED) } }, async (home) => {
  for (const [mode, before] of [['homework', '甲乙丙丁戊己庚'], ['exam', '']]) {
    const id = await home.start(`匯出 ${mode}`, { mode });
    await home.whenStatus(id, 'ready');
    const r = home.h.run(['export', home.lessonDir(id)]);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(marksIn(fs.readFileSync(r.stdout.trim(), 'utf8')), before, mode);
    assert.equal(marksIn(await planOf(home, id)), before, mode);
  }
}));

const without = (title) => TITLES.filter((t) => t !== title).map((t) => `## ${t}\n${PLAN_PARTS[t]}\n`).join('\n');
const BAD = {
  少一段: [without('從哪個問題開始'), /缺少段落「## 從哪個問題開始」/],
  重複一段: [`${VALID_BLUEPRINT}\n## 一路用的例子\n又一個\n`, /段落「## 一路用的例子」出現 2 次/],
  空白的一段: [plan({ 完整解答: ' ' }), /段落「## 完整解答」是空的/],
  順序錯: [[TITLES[1], TITLES[0], ...TITLES.slice(2)].map((t) => `## ${t}\n${PLAN_PARTS[t]}\n`).join('\n'), /順序不對：第 1 段要是「## 學完能做到什麼」/],
  前面多一段: [`## 補充閱讀\n看書\n\n${VALID_BLUEPRINT}`, /多了段落「## 補充閱讀」/],
  多一段: [`${VALID_BLUEPRINT}\n## 補充閱讀\n看書\n`, /多了段落「## 補充閱讀」/],
};

test('設計 T44 教案不合格：請老師照問題重寫；連續三次都不合格就是沒準備好，可以重試', () => withHome({}, async (home) => {
  const topicOf = (call) => /課名：(.+)/.exec(call.prompt)[1];
  let stubborn = true;
  home.teacher.handlers.plan = (call) => {
    const again = asked(call).includes('上一次寫的教案不合格');
    call.say(topicOf(call) === '一直寫錯' ? (stubborn ? BAD.少一段[0] : VALID_BLUEPRINT) : again ? VALID_BLUEPRINT : BAD[topicOf(call)][0]);
  };
  for (const [name, [, problem]] of Object.entries(BAD)) {
    const id = await home.start(name);
    await home.whenStatus(id, 'ready');
    const calls = home.teacher.of('plan').filter((c) => topicOf(c) === name).map(asked);
    assert.equal(calls.length, 2, name);
    assert.match(calls[1], problem, name);
    assert.equal(await planOf(home, id), VALID_BLUEPRINT, name);
  }
  const id = await home.start('一直寫錯');
  const { error } = await home.whenStatus(id, 'not_ready');
  assert.deepEqual([error.code, error.detail], ['bad_plan', '缺少段落「## 從哪個問題開始」']);
  assert.equal(home.teacher.of('plan').filter((c) => topicOf(c) === '一直寫錯').length, 3);
  assert.equal(await planOf(home, id), null);
  stubborn = false;
  assert.equal((await post(home, id, { kind: 'retry' })).status, 200);
  await home.whenStatus(id, 'ready');
}));

test('設計 T44 AI 寫教案前先說了一句話：那句不存、也不用重寫', () =>
  withHome({ teacher: { plan: (call) => call.say(`我會先查資料，再整理成教案。\n${VALID_BLUEPRINT}`) } }, async (home) => {
  const id = await home.start('季風');
  await home.whenStatus(id, 'ready');
  assert.equal(home.teacher.of('plan').length, 1);
  assert.equal(await planOf(home, id), VALID_BLUEPRINT);
}));

test('設計 T44 上課中補教案寫得不合格：原本的教案不變，課照上', () =>
  withHome({ teacher: { revise_plan: (call) => call.say(BAD.順序錯[0]), plan: (call) =>
    call.say(asked(call).includes('不合格') ? BAD.順序錯[0] : VALID_BLUEPRINT) } }, async (home) => {
  const id = await home.start('季風');
  await home.whenStatus(id, 'ready');
  assert.equal((await home.api('POST', '/api/materials', { kind: 'url', url: 'https://example.com/a', lessonId: id })).status, 201);
  await until(() => home.teacher.of('turn').length === 2, '下一回合');
  await home.whenStatus(id, 'ready');
  assert.equal(home.teacher.of('revise_plan').length, 1);
  assert.equal(await planOf(home, id), VALID_BLUEPRINT);
}));

test('藏答案的課，老師多寫的標題裡有答案：停下來的原因不顯示那個標題', () =>
  withHome({ teacher: { plan: (call) => call.say(`${VALID_BLUEPRINT}\n## 答案是 42\n如上\n`) } }, async (home) => {
  const id = await home.start('作業', { mode: 'homework' });
  assert.match((await home.whenStatus(id, 'not_ready')).error.detail, /多了別的段落，只能有/);
  assert.ok(!(await home.api('GET', `/api/lessons/${id}`)).text.includes('答案是 42'));
}));

// ---- 不支援的課與接著上 ----
const headFile = (home, id) => path.join(home.lessonDir(id), 'lesson.json');
const editHead = (home, id, change) =>
  fs.writeFileSync(headFile(home, id), JSON.stringify(change(JSON.parse(fs.readFileSync(headFile(home, id), 'utf8')))));
const filesOf = (dir) => fs.readdirSync(dir, { recursive: true }).sort().filter((f) => fs.statSync(path.join(dir, f)).isFile())
  .map((f) => [f, fs.readFileSync(path.join(dir, f), 'utf8')]);

test('設計 T53 沒有格式版本、版本比程式新的課：算進讀不出來的堂數，打開說明不支援，檔案都不變；其他課照常', () => withHome({}, async (home) => {
  const [old, newer, fine] = [await home.start('沒有版本'), await home.start('比較新'), await home.start('正常的')];
  for (const id of [old, newer, fine]) await home.whenStatus(id, 'ready');
  editHead(home, old, ({ format: _f, ...head }) => head);
  editHead(home, newer, (head) => ({ ...head, format: 3 }));
  const before = [old, newer].map((id) => filesOf(home.lessonDir(id)));
  await home.restart();
  const list = (await home.api('GET', '/api/lessons')).json;
  assert.deepEqual([list.unreadable, list.lessons.map((l) => l.id)], [2, [fine]]);
  for (const id of [old, newer]) {
    for (const [method, target, body] of [['GET', ''], ['GET', '/stream'], ['GET', '/review'],
      ['POST', '/events', { kind: 'ask', type: 'chat', text: '嗨' }], ['PATCH', '', { title: '改名' }], ['PATCH', '', { tutor: 'chef' }],
        ['PUT', '/seen', { seen: 1 }], ['DELETE', '']]) {
      const res = await home.api(method, `/api/lessons/${id}${target}`, body);
      assert.deepEqual([res.status, res.json?.error.code, res.json?.error.message], [409, 'unsupported_format', '這堂課的格式不支援'],
        `${method} ${target}`);
    }
  }
  assert.deepEqual([old, newer].map((id) => filesOf(home.lessonDir(id))), before);
  assert.equal((await home.lesson(fine)).status, 'ready');
}));

test('設計 T53 記著不存在的老師編號：預設與課程都用文老師，課照上', () => withHome({}, async (home) => {
  const id = await home.start('季風');
  await home.whenStatus(id, 'ready');
  editHead(home, id, (head) => ({ ...head, tutor: 'nobody' }));
  const file = path.join(home.h.home, 'preferences.json');
  fs.writeFileSync(file, JSON.stringify({ ...(fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {}), tutor: 'nobody' }));
  assert.equal((await home.api('GET', '/api/preferences')).json.tutor, 'steady');
  await post(home, id, { kind: 'answer', turn: 1, optionIndex: 0 });
  await until(() => home.teacher.of('turn').length === 2, '下一回合');
  await home.whenStatus(id, 'ready');
  assert.match(home.teacher.of('turn')[1].prompt, /這堂課的老師：steady/);
  const next = await home.start('下一堂');
  await home.whenStatus(next, 'ready');
  assert.equal((await home.lesson(next)).tutor, 'steady');
}));

test('設計 T49 上到一半的課，存檔不符合題目的規則（考題沒有題目、題目後面還有圖）：照樣接著上，原本的一條都沒變', () =>
  withHome({ teacher: { turn: (call) => call.commands(plainTurn(3)) } }, async (home) => {
  const { dir } = JSON.parse(home.h.run(['new', '--title', '上到一半']).stdout);
  const id = path.basename(dir);
  assert.equal(home.h.run(['plan', dir, '-'], { input: VALID_BLUEPRINT }).status, 0);
  const svg = STATIC_SVG.replace('<rect', '<g data-layer="底"><rect').replace('</svg>', '</g></svg>');
  const turns = [
    [say('開場'), write('t1', '<p>第一塊</p>', 'board', '白板'), choices(['甲', '乙'], 'quiz')],
    [question('q', '<p>題目</p>', 'board'),
      { do: 'show', id: 'fig', board: 'board', as: 'sketch', svg, walk: [{ layer: '底', words: '看這裡' }] }, choices(['甲', '乙'], 'quiz')],
  ];
  const file = path.join(dir, 'commands.jsonl');
  fs.writeFileSync(file, turns.flatMap((cmds, i) => cmds.map((c, n) => `${JSON.stringify({ ...c, turn: i + 1, n, closing: false })}\n`))
    .join(''));
  const before = fs.readFileSync(file, 'utf8');
  assert.equal((await post(home, id, { kind: 'answer', turn: 2, optionIndex: 1 })).status, 200);
  assert.equal((await home.whenStatus(id, 'ready')).turns, 3);
  assert.ok(fs.readFileSync(file, 'utf8').startsWith(before));
  assert.deepEqual(commands(dir).slice(6).map((c) => [c.turn, c.n]), [[3, 0], [3, 1], [3, 2]]);
  assert.match(asked(home.teacher.of('turn')[0]), /"text":"乙"/);
}));
