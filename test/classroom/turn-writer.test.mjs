// 網頁上課時老師寫錯白板指令：請它重寫、跳過、補題目，課照上。首頁 server 的 HTTP，後面是假的 AI。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { choices, commands, question, say, write } from '../helpers.mjs';
import { asked, until } from '../fake-teacher.mjs';
import { withHome } from '../home-helpers.mjs';
import { STATIC_SVG } from '../interactive-helpers.mjs';

const DEFAULT_ASK = ['繼續', '換個方式講'];
const saved = (home, id) => commands(home.lessonDir(id));
const post = (home, id, event) => home.api('POST', `/api/lessons/${id}/events`, event);
const first = write('a', '<p>第一塊</p>', 'board', '白板');
/** 只留看得出是哪一條的部分。 */
const brief = (cmds) => cmds.map((c) => c.id ?? c.words ?? c.options);

/** cases：{課名: {turn: 老師寫的指令, fix: 每次重寫時回的指令}}。同一個首頁一次開完，回傳 {課名: {id, cmds, fixes: 請老師重寫的內容}}。 */
async function teach(home, cases) {
  const of = (call) => cases[/課名：(.+)/.exec(call.prompt)[1]];
  const count = {};
  home.teacher.handlers.turn = (call) => call.commands(of(call).turn);
  home.teacher.handlers.fix = (call) => {
    const name = /課名：(.+)/.exec(call.prompt)[1];
    const n = (count[name] = (count[name] ?? 0) + 1) - 1;
    const replies = of(call).fix ?? [];
    call.commands([replies[n] ?? replies.at(-1) ?? say('')]);
  };
  const ids = {};
  for (const name of Object.keys(cases)) ids[name] = await home.start(name);
  const out = {};
  for (const [name, id] of Object.entries(ids)) {
    const lesson = await home.whenStatus(id, 'ready', 60_000);
    assert.equal(lesson.error, null, name);
    out[name] = { id, cmds: saved(home, id), fixes: home.teacher.of('fix').filter((c) => c.prompt.includes(`課名：${name}\n`)).map(asked) };
  }
  return out;
}

const mark = (more) => ({ do: 'mark', on: 'a', words: '第一塊', with: 'marker', color: 'yellow', ...more });
/** 每一種填錯的指令，和請老師重寫時要說出的話。 */
const WRONG = {
  指令名稱: [{ do: 'sing', words: '啦' }, /do 只能是 say、note、show、mark、rest、ask，收到 "sing"/],
  放哪裡: [{ ...write('x', '<p>字</p>', 'board'), place: 'nowhere' }, /place 只能是 body、question、recap/],
  哪種圖: [{ do: 'show', id: 'x', board: 'board', as: 'banner', svg: STATIC_SVG }, /as 只能是 sketch、plot、picture、play/],
  標法: [mark({ with: 'stamp' }), /with 只能是 marker、ring/],
  螢光筆配藍色: [mark({ color: 'blue' }), /with 是 marker 時，color 只能是 yellow、green，收到 "blue"/],
  標不存在的字: [mark({ words: '沒有的字' }), /找不到要標的字「沒有的字」/],
  圖帶了位置: [{ do: 'show', id: 'x', board: 'board', as: 'sketch', svg: STATIC_SVG, place: 'body' }, /show 不能帶 place/],
  占位: [{ do: 'show', id: 'x', board: 'board', as: 'play', soon: true, caption: '拖拖看' }, /占位（soon）只能放在前段/],
};

test('設計 T40 填錯的指令：請老師重寫那一條並說出可以用的值；重寫兩次還是錯就跳過，其他照播', () => withHome({}, async (home) => {
  const cases = Object.fromEntries(Object.entries(WRONG)
    .map(([name, [bad]]) => [name, { turn: [first, bad, say('照常講'), choices()], fix: [bad] }]));
  const got = await teach(home, cases);
  for (const [name, [, problem]] of Object.entries(WRONG)) {
    const { cmds, fixes } = got[name];
    assert.deepEqual(brief(cmds), ['a', '照常講', ['繼續', '換個例子']], name);
    assert.equal(fixes.length, 2, name);
    assert.match(fixes[0], problem, name);
  }
}));

test('設計 T40 重寫對了就接在原本的位置；存檔帶回合、第幾條與是不是收尾', () => withHome({}, async (home) => {
  const { 改好: { cmds, fixes } } = await teach(home,
    { 改好: { turn: [first, WRONG.放哪裡[0], choices()], fix: [write('x', '<p>改好的</p>', 'board')] } });
  assert.deepEqual(cmds, [first, write('x', '<p>改好的</p>', 'board'), choices()].map((c, n) => ({ ...c, turn: 1, n, closing: false })));
  assert.equal(fixes.length, 1);
}));

const quiz = choices(['甲', '乙'], 'quiz');
const toWrite = (more) => ({ ...choices(['先給我提示'], 'write'), ...more });

test('設計 T42 少了題目：請老師補一條，補好了放在 ask 前面；補來的不能用就由程式做一塊，課照樣能作答', () => withHome({}, async (home) => {
  const walk = [{ layer: '底', words: '圖裡的最後一句' }];
  const layered = STATIC_SVG.replace('<rect', '<g data-layer="底"><rect').replace('</svg>', '</g></svg>');
  const got = await teach(home, {
    老師補好: { turn: [first, say('想一想'), quiz], fix: [question('q', '<p>哪一個比較快？</p>', 'board')] },
    最後一段講稿: { turn: [first, say('前一句'), say('a < b 對嗎？'), toWrite({ task: '寫出理由' })], fix: [say('不是題目')] },
    邊畫邊講的也算: { turn: [say('先看圖'), { do: 'show', id: 'fig', board: 'board', title: '白板', as: 'sketch', svg: layered, walk }, quiz],
      fix: [say('不是題目')] },
    沒有講稿用要寫什麼: { turn: [first, toWrite({ task: '寫出理由' })], fix: [say('不是題目')] },
    沒有講稿的考題: { turn: [first, quiz], fix: [say('不是題目')] },
    沒有講稿的自己寫: { turn: [first, toWrite()], fix: [say('不是題目')] },
    還沒有白板: { turn: [say('直接問你一題'), quiz], fix: [question('q', '<p>題目</p>', 'board')] }, // 沒帶 title，不合格
    補在別塊白板: { turn: [first, say('想一想'), quiz], fix: [question('q', '<p>題目</p>', 'other', '別塊')] },
  });
  const asks = (name) => {
    const { cmds, fixes } = got[name];
    assert.equal(fixes.length, 1, `${name}：只請老師補一次`);
    assert.match(fixes[0], /這回合還沒有題目。只輸出一條 place 是 question 的 note/, name);
    assert.deepEqual(cmds.slice(-2).map((c) => c.place ?? c.do), ['question', 'ask'], name);
    return cmds.at(-2);
  };
  assert.equal(asks('老師補好').id, 'q');
  const made = {
    最後一段講稿: 'a &lt; b 對嗎？', 邊畫邊講的也算: '圖裡的最後一句', 沒有講稿用要寫什麼: '寫出理由', 沒有講稿的考題: '請選一個答案', 沒有講稿的自己寫: '寫下你的想法', 補在別塊白板: '想一想',
  };
  for (const [name, text] of Object.entries(made)) assert.deepEqual([asks(name).board, asks(name).html], ['board', `<p>${text}</p>`], name);
  const fresh = asks('還沒有白板');
  assert.deepEqual([fresh.title, fresh.html], ['還沒有白板', '<p>直接問你一題</p>'], '開一塊用課名當標題的白板');

  const { id } = got.沒有講稿的考題;
  home.teacher.handlers.turn = (call) => call.commands([write('next', '<p>下一塊</p>', 'board'), quiz]);
  assert.equal((await post(home, id, { kind: 'answer', turn: 1, optionIndex: 1 })).status, 200);
  await until(async () => (await home.lesson(id)).turns === 2, '下一回合');
  await home.whenStatus(id, 'ready');
  const questions = saved(home, id).filter((c) => c.place === 'question');
  assert.equal(new Set(questions.map((c) => c.id)).size, 2, '程式做的題目每一題都是新的 id');
}));

test('設計 T42 三次都用完，或題目那條剛被跳過：不再請老師補，直接由程式做', () => withHome({}, async (home) => {
  const bad = (id) => ({ ...write(id, '<p>放錯</p>', 'board'), place: 'nowhere' });
  const wrong = question('q', '<p>題目</p>', 'other', '別塊'); // 不在這回合最後那塊白板上
  const got = await teach(home, {
    次數用完: { turn: [first, bad('x'), bad('y'), say('最後一句'), quiz], fix: [bad('x')] },
    題目被跳過: { turn: [first, say('最後一句'), wrong, quiz], fix: [wrong] },
  });
  for (const [name, times] of [['次數用完', 3], ['題目被跳過', 2]]) {
    const { cmds, fixes } = got[name];
    assert.equal(fixes.length, times, name);
    assert.ok(!fixes.some((f) => f.includes('這回合還沒有題目')), name);
    assert.deepEqual([cmds.at(-2).place, cmds.at(-2).html, cmds.at(-1).about], ['question', '<p>最後一句</p>', 'quiz'], name);
  }
}));

test('設計 T61 一回合兩塊題目、題目後面又放圖：請老師重寫，不行就跳過；今日重點、標記、講稿可以放在題目後面', () => withHome({}, async (home) => {
  const q = question('q', '<p>題目</p>', 'board');
  const figure = { do: 'show', id: 'fig', board: 'board', as: 'sketch', svg: STATIC_SVG };
  const second = question('q2', '<p>第二題</p>', 'board');
  const after = [{ ...write('r', '<p>重點</p>', 'board'), place: 'recap' }, mark(), say('選一個')];
  const got = await teach(home, {
    兩塊題目: { turn: [first, q, second, quiz], fix: [second] },
    題目後放圖: { turn: [first, q, figure, quiz], fix: [figure] },
    題目後放別的: { turn: [first, q, ...after, quiz] },
  });
  for (const [name, problem] of [['兩塊題目', /一回合只能有一塊題目（這回合已經有 q）/], ['題目後放圖', /題目後面不能再放新的板書或圖/]]) {
    assert.match(got[name].fixes[0], problem, name);
    assert.deepEqual([got[name].fixes.length, brief(got[name].cmds)], [2, ['a', 'q', ['甲', '乙']]], name);
  }
  assert.deepEqual([got.題目後放別的.fixes.length, got.題目後放別的.cmds.length], [0, 6]);
}));

test('設計 T66 同一個 id 再出現：同一塊白板的換掉，換了白板、沿用題目 id 的不收；帶標題的那條被跳過時後面的沿用標題', () => withHome({}, async (home) => {
  const moved = write('a', '<p>搬家</p>', 'other', '別塊');
  const untitled = write('b', '<p>沒有標題</p>', 'new');
  const titled = { ...write('b', '<p>放錯</p>', 'new', '新白板'), place: 'nowhere' };
  const got = await teach(home, {
    換內容: { turn: [first, write('a', '<p>新內容</p>', 'board'), choices()] },
    換白板: { turn: [first, moved, choices()], fix: [moved] },
    沒有標題: { turn: [first, untitled, choices()], fix: [untitled] },
    沿用標題: { turn: [first, titled, write('c', '<p>接著寫</p>', 'new'), choices()], fix: [titled] },
  });
  assert.deepEqual([got.換內容.fixes.length, got.換內容.cmds.map((c) => c.html ?? '')], [0, ['<p>第一塊</p>', '<p>新內容</p>', '']]);
  assert.match(got.換白板.fixes[0], /id a 已經是 board 白板上的 note/);
  assert.match(got.沒有標題.fixes[0], /白板 new 第一次出現，要帶 title/);
  for (const name of ['換白板', '沒有標題']) assert.deepEqual(brief(got[name].cmds), ['a', ['繼續', '換個例子']], name);
  assert.deepEqual(got.沿用標題.cmds.map((c) => [c.id, c.title]), [['a', '白板'], ['c', '新白板'], [undefined, undefined]]);

  const { id } = got.換內容;
  const old = question('q', '<p>第一題</p>', 'board');
  const tries = [[old, quiz], [{ ...old, html: '<p>又一題</p>' }, quiz]];
  home.teacher.handlers.turn = (call) => call.commands(tries.shift());
  home.teacher.handlers.fix = (call) => call.commands([old]);
  for (const turns of [2, 3]) {
    await post(home, id, { kind: 'ask', type: 'chat', text: '出一題' });
    await until(async () => (await home.lesson(id)).turns === turns, `第 ${turns} 回合`);
    await home.whenStatus(id, 'ready');
  }
  assert.match(asked(home.teacher.of('fix').at(-1)), /id q 已經用過，每一題都要用新的 id/);
  assert.notEqual(saved(home, id).at(-2).id, 'q');
}));

test('設計 T66 帶標題的那條寫成跳脫字元、又被跳過：後面的沿用解碼後的白板名稱與標題，整條壞掉的 JSON 也一樣；解不開的用原文', () => withHome({}, async (home) => {
  const next = [write('c', '<p>接著寫</p>', '新板'), choices()];
  // 第一種是合法的 JSON，只是放錯位置；第二種後面少了括號，只能從原文讀
  const bad = {
    放錯位置: String.raw`{"do":"note","id":"b","board":"\u65b0\u677f","title":"\u540d\u4eba \"A\"","place":"nowhere","html":"<p>字</p>"}`,
    壞掉的JSON: String.raw`{"do":"note","id":"b","board":"\u65b0\u677f","title":"\u540d\u4eba \"A\"","place":"body","html":"<p>字</p>"`,
    解不開的跳脫: String.raw`{"do":"note","id":"b","board":"新板","title":"面積 \(x\)","place":"body","html":"<p>字</p>"}`,
  };
  const of = (call) => bad[/課名：(.+)/.exec(call.prompt)[1]];
  home.teacher.handlers.turn = (call) => {
    call.commands([first]);
    call.say(`${of(call)}\n`);
    call.commands(next);
  };
  home.teacher.handlers.fix = (call) => call.say(`${of(call)}\n`);
  for (const name of Object.keys(bad)) {
    const id = await home.start(name);
    await home.whenStatus(id, 'ready');
    assert.deepEqual(saved(home, id).map((c) => [c.id, c.board, c.title]),
      [['a', 'board', '白板'], ['c', '新板', name === '解不開的跳脫' ? String.raw`面積 \(x\)` : '名人 "A"'], [undefined, undefined, undefined]], name);
  }
}));

test('設計 T68 超過張數、字數、尺寸，或沒有生圖 key：請老師重寫並說出上限；一直沒有合格的 ask 就補上兩個選項', () => withHome({}, async (home) => {
  const picture = { do: 'show', id: 'pic', board: 'board', as: 'picture', describe: '一座山' };
  const long = say('長'.repeat(121));
  const small = { do: 'show', id: 'fig', board: 'board', as: 'sketch', svg: STATIC_SVG.replace('0 0 400 300', '0 0 100 100') };
  const alone = choices(['只有一個']);
  const got = await teach(home, {
    沒有生圖: { turn: [first, picture, choices()], fix: [picture] },
    講太長: { turn: [first, long, choices()], fix: [long] },
    圖太小: { turn: [first, small, choices()], fix: [small] },
    選項不對: { turn: [first, alone], fix: [alone] },
    沒有選項: { turn: [first] },
  });
  assert.match(got.沒有生圖.fixes[0], /沒有生圖 key，不能用 picture/);
  assert.match(got.講太長.fixes[0], /words 超過 120 字（121 字）/);
  assert.match(got.圖太小.fixes[0], /W 在 240–680、H 在 180–480/);
  assert.match(got.選項不對.fixes[0], /about 是 next 時 options 要 2–3 個/);
  for (const name of ['沒有生圖', '講太長', '圖太小']) assert.deepEqual(brief(got[name].cmds), ['a', ['繼續', '換個例子']], name);
  for (const name of ['選項不對', '沒有選項']) assert.deepEqual([got[name].cmds.length, got[name].cmds.at(-1).about, got[name].cmds.at(-1).options],
    [2, 'next', DEFAULT_ASK], name);
  assert.equal(got.沒有選項.fixes.length, 0);
}));

test('設計 T68 有生圖 key：一回合第二張插圖不收', () =>
  withHome({ env: { GEMINI_API_KEY: 'fake-key', WHITEBOARD_TUTOR_IMAGE_ENDPOINT: 'http://127.0.0.1:9' } }, async (home) => {
  const picture = (id) => ({ do: 'show', id, board: 'board', as: 'picture', describe: '一座山' });
  const { 兩張: { cmds, fixes } } = await teach(home,
    { 兩張: { turn: [first, picture('p1'), picture('p2'), choices()], fix: [picture('p2')] } });
  assert.match(fixes[0], /一回合最多 1 張 picture/);
  assert.deepEqual(brief(cmds), ['a', 'p1', ['繼續', '換個例子']]);
}));

test('收尾回合：題目與 ask 不收，也不會補選項', () => withHome({ teacher: {
  final: (call) =>
    call.commands([say('今天學到這些'), write('summary', '<p>重點整理</p>', 'board'), question('q', '<p>再考一題</p>', 'board'), choices()]),
  fix: (call) => call.commands([choices()]),
} }, async (home) => {
  const id = await home.start('收尾');
  await home.whenStatus(id, 'ready');
  await post(home, id, { kind: 'end' });
  assert.equal((await home.whenStatus(id, 'done')).closeFailed, false);
  assert.deepEqual(saved(home, id).filter((c) => c.closing).map((c) => c.words ?? c.id ?? c.do), ['今天學到這些', 'summary']);
  const fixes = home.teacher.of('fix').map(asked);
  assert.match(fixes[0], /收尾回合不能有題目/);
  assert.ok(fixes.some((f) => f.includes('收尾回合不能有 ask')));
}));

test('設計 T41 點白板上一塊發問：老師收到 {board, id, excerpt}；少欄位、空白、多出別的都 400，沒有記下來', () => withHome({}, async (home) => {
  const id = await home.start('季風');
  await home.whenStatus(id, 'ready');
  const target = { board: 'board', id: 't1', excerpt: '第 1 塊板書' };
  const ask = (t) => post(home, id, { kind: 'ask', type: 'item', text: '這是什麼', target: t });
  const { board: _b, ...noBoard } = target;
  const { id: _i, ...noId } = target;
  const { excerpt: _e, ...noExcerpt } = target;
  for (const bad of [noBoard, noId, noExcerpt, { ...target, excerpt: ' ' }, { ...target, place: 'body' }]) {
    const res = await ask(bad);
    assert.deepEqual([res.status, res.json.error.code], [400, 'invalid'], JSON.stringify(bad));
  }
  assert.equal(home.teacher.of('turn').length, 1);
  assert.equal((await ask(target)).status, 200);
  await until(() => home.teacher.of('turn').length === 2, '下一回合');
  assert.ok(asked(home.teacher.of('turn')[1]).includes(`"target":${JSON.stringify(target)}`));
  await home.whenStatus(id, 'ready');
}));
