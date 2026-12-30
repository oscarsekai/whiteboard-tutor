import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { makeHome, newLesson, commands, jsonl, choices, write, question, say, sendTurn } from './helpers.mjs';

const svg = (inner = '<rect x="1" y="1" width="10" height="10"/>', viewBox = '0 0 680 380') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}">${inner}</svg>`;
const diagram = (id, inner, extra = {}) => ({ do: 'show', id, as: 'sketch', svg: svg(inner), board: 'redis_arch', ...extra });
const graph = (plot, id = 'g1') => ({ do: 'show', id, as: 'plot', plot, board: 'redis_arch' });
const hl = (on, words, color = 'green') => ({ do: 'mark', on, words, with: 'marker', color });
const first = (text = '<p>開場</p>') => write('intro', text, 'redis_arch', 'Redis 架構');

function setup() {
  const h = makeHome();
  const dir = newLesson(h);
  return { h, dir };
}

function expectReject(h, dir, cmds, pattern, label, { final = false } = {}) {
  const before = fs.existsSync(path.join(dir, 'commands.jsonl')) ? fs.readFileSync(path.join(dir, 'commands.jsonl'), 'utf8') : null;
  const args = ['turn', dir, '-'];
  if (final) args.push('--final');
  const r = h.run(args, { input: typeof cmds === 'string' ? cmds : jsonl(cmds) });
  assert.notEqual(r.status, 0, `${label}：應拒收`);
  assert.equal(r.stdout, '', label);
  if (pattern) assert.match(r.stderr, pattern, label);
  const after = fs.existsSync(path.join(dir, 'commands.jsonl')) ? fs.readFileSync(path.join(dir, 'commands.jsonl'), 'utf8') : null;
  assert.equal(after, before, `${label}：commands.jsonl 不變`);
  return r;
}

test('T5 送 5 條合格指令：turn、n、closing、輸出', () => {
  const { h, dir } = setup();
  const cmds = [say('今天講 Redis'), first('<p>Redis 很快</p>'), { do: 'rest', seconds: 0.5 }, hl('intro', 'Redis 很快', 'yellow'), choices()];
  const r = h.run(['turn', dir, '-'], { input: jsonl(cmds) });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), '{"turn":1,"count":5}');
  const lines = commands(dir);
  assert.equal(lines.length, 5);
  lines.forEach((c, i) => {
    assert.equal(c.turn, 1);
    assert.equal(c.n, i);
    assert.equal(c.closing, false);
    assert.equal(c.do, cmds[i].do);
  });
  assert.deepEqual(sendTurn(h, dir, [say('第二回合'), choices()]), { turn: 2, count: 2 });
});

test('T6 要標的字找不到時拒收；跨標籤、實體、跨段、span 大小寫都收下', () => {
  const { h, dir } = setup();
  const r = expectReject(h, dir, [first('<p>任何時刻</p>'), say('看這裡'), hl('intro', '不存在的字'), choices()], /找不到要標的字/, '找不到');
  assert.match(r.stderr, /第 3 條/);
  sendTurn(h, dir, [
    first('<p><b>50%</b> 是向陽</p>'),
    hl('intro', '50% 是向陽'),
    write('amp', '<p>A &amp; B</p>'),
    hl('amp', 'A & B', 'yellow'),
    write('two', '<p>第一行</p><p>第二行</p>'),
    hl('two', '第一行\n第二行'),
    write('color', '<p><span style="Color: #b4472a;">紅字</span>重點</p>'),
    { do: 'mark', with: 'ring', on: 'color', color: 'red', words: '紅字重點' },
    choices(),
  ]);
});

test('T6 數字實體、\\$、數學式也能比對', () => {
  const { h, dir } = setup();
  sendTurn(h, dir, [
    first('<p>it&#39;s &#x27;ok&#x27; 價格 \\$5，式子 $x^2 = 2x + 3$ 成立</p>'),
    hl('intro', "it's 'ok' 價格 $5"),
    hl('intro', '2x + 3$ 成立'),
    choices(),
  ]);
});

const T7_CASES = [
  ['不認得的指令', [first(), { do: 'explode' }, choices()], /第 2 條（explode）：do 只能是 say、note、show、mark、rest、ask，收到 "explode"/],
  ['note 缺 id', [{ do: 'note', html: '<p>x</p>', board: 's', place: 'body', title: 'S' }, choices()], /缺少 id/],
  ['note 缺 board', [{ do: 'note', id: 'x', html: '<p>x</p>', place: 'body' }, choices()], /缺少 board/],
  ['note 缺 html', [{ ...first(), html: undefined }, choices()], /要有 html/],
  ['mark 顏色', [first('<p>abc</p>'), hl('intro', 'abc', 'purple'), choices()], /第 2 條（mark）：with 是 marker 時，color 只能是 yellow、green，收到 "purple"/],
  ['螢光筆配藍色', [first('<p>abc</p>'), hl('intro', 'abc', 'blue'), choices()], /with 是 marker 時[^\n]*yellow、green，收到 "blue"/],
  ['圈起來配黃色', [first('<p>abc</p>'), { ...hl('intro', 'abc', 'yellow'), with: 'ring' }, choices()], /with 是 ring 時[^\n]*blue、red，收到 "yellow"/],
  ['with 不認得', [first('<p>abc</p>'), { ...hl('intro', 'abc'), with: 'stamp' }, choices()], /with 只能是 marker、ring，收到 "stamp"/],
  ['place 不認得', [{ ...first(), place: 'banner' }, choices()], /place 只能是 body、question、recap，收到 "banner"/],
  ['as 不認得', [first(), diagram('d1', '<rect/>', { as: 'hologram' }), choices()], /as 只能是 sketch、plot、picture、play，收到 "hologram"/],
  ['rest -1', [first(), { do: 'rest', seconds: -1 }, choices()], /seconds 要是 0 到 10/],
  ['rest 20', [first(), { do: 'rest', seconds: 20 }, choices()], /seconds 要是 0 到 10/],
  ['rest 不是數字', [first(), { do: 'rest', seconds: '1' }, choices()], /seconds 要是 0 到 10/],
  ['&copy;', [first('<p>&copy; 2024</p>'), choices()], /&copy;/],
  ['picture 缺 describe', [first(), { do: 'show', id: 'pic', as: 'picture', board: 'redis_arch' }, choices()], /describe/],
  ['show 放進板書那一欄', [first(), diagram('d1', '<rect/>', { place: 'body' }), choices()], /show 不能帶 place/],
  ['新白板沒標題', [write('x', '<p>x</p>', 'nowhere'), choices()], /白板 nowhere 第一次出現，要帶 title/],
  ['同白板不同標題', [first(), write('x', '<p>x</p>', 'redis_arch', '別的標題'), choices()], /title 要跟第一次一樣（「Redis 架構」）/],
  ['script', [first('<p>hi<script>alert(1)</script></p>'), choices()], /script/],
  ['onclick', [first('<p onclick="x()">hi</p>'), choices()], /onclick/],
  ['span 非色票', [first('<p><span style="color:#FF00FF">x</span></p>'), choices()], /#B4472A、#2563A8、#3B7D4F、#2A3140[^\n]*#FF00FF/],
  ['viewBox 錯', [first(), { ...diagram('d1', '<rect/>'), svg: svg('<rect/>', '0 0 100 100') }, choices()], /viewBox/],
  ['svg script', [first(), diagram('d1', '<script>alert(1)</script>'), choices()], /script/],
  ['svg style', [first(), diagram('d1', '<style>rect{}</style>'), choices()], /style/],
  ['svg animate', [first(), diagram('d1', '<rect><animate attributeName="x"/></rect>'), choices()], /animate/],
  ['svg set', [first(), diagram('d1', '<rect><set attributeName="x" to="1"/></rect>'), choices()], /set/],
  ['svg onload', [first(), diagram('d1', '<rect onload="x()"/>'), choices()], /onload/],
  ['svg foreignObject', [first(), diagram('d1', '<foreignObject></foreignObject>'), choices()], /foreignObject/],
  ['svg image', [first(), diagram('d1', '<image href="#a"/>'), choices()], /image/],
  ['svg 外部 href', [first(), diagram('d1', '<use href="https://evil.example/x.svg#a"/>'), choices()], /href/],
  ['svg url( 外部', [first(), diagram('d1', '<rect style="fill:url(https://evil.example/a)"/>'), choices()], /url/],
  ['標圖', [first(), diagram('d1', '<rect/>', { caption: '圖' }), hl('d1', '圖'), choices()], /d1 是 show，只能標 note/],
  ['標記在板書前面', [hl('intro', '開場'), first(), choices()], /第 1 條（mark）[^\n]*排在前面的 note/],
  ['id 換白板', [first(), write('intro', '<p>開場</p>', 'other', '其他'), choices()], /id intro 已經是 redis_arch 白板上的 note/],
  ['id 換種類', [first(), diagram('intro', '<rect/>'), choices()], /id intro 已經是[^\n]*do、board、place 都要一樣/],
  ['id 換 place', [first(), { ...write('intro', '<p>開場</p>'), place: 'recap' }, choices()], /id intro 已經是[^\n]*place 是 body/],
  ['say 超過 120 字', [first(), say('字'.repeat(121)), choices()], /120/],
  ['say 沒有 words', [first(), { do: 'say' }, choices()], /第 2 條（say）：say 要有 words/],
  ['中間有 ask', [first(), choices(), say('還沒完'), choices()], /第 2 條：ask 只能放在回合最後/],
  ['沒以 ask 結尾', [first(), say('結束')], /剛好一個 ask 結尾/],
  ['選項只有 1 個', [first(), choices(['只有一個'])], /options 要 2–3 個/],
  ['選項 4 個', [first(), choices(['a', 'b', 'c', 'd'])], /options 要 2–3 個/],
  ['選項空字串', [first(), choices(['a', ' '])], /options 的每一項/],
  ['about 不認得', [first(), choices(['a', 'b'], 'vote')], /about 只能是 next、quiz、write，收到 "vote"/],
  ['write 沒有退路', [first(), question('q'), { do: 'ask', about: 'write' }], /about 是 write 時 options 要 1–2 個/],
  ['write 退路是空的', [first(), question('q'), choices([], 'write')], /about 是 write 時 options 要 1–2 個/],
  ['write 退路 3 個', [first(), question('q'), choices(['a', 'b', 'c'], 'write')], /about 是 write 時 options 要 1–2 個/],
  ['write 的 task 太長', [first(), question('q'), { ...choices(['先給我提示'], 'write'), task: '字'.repeat(61) }], /task 最多 60 字/],
  ['write 的 task 空白', [first(), question('q'), { ...choices(['先給我提示'], 'write'), task: ' ' }], /task 要是非空字串/],
  ['task 只給 write', [first(), { ...choices(), task: '寫下算式' }], /task 只有 about 是 write 時能用/],
  ['不是 JSON', 'not json\n', /第 1 條：不是合法的 JSON/],
];

test('T7 不合格的指令整批拒收並寫出原因', () => {
  const { h, dir } = setup();
  for (const [label, cmds, pattern] of T7_CASES) expectReject(h, dir, cmds, pattern, label);
});

test('T7 say 剛好 120 字（不算空白）收下', () => {
  const { h, dir } = setup();
  sendTurn(h, dir, [first(), say('字'.repeat(100) + '  ' + '字'.repeat(20)), choices()]);
});

const spec = (curves, extra = {}) => ({ xRange: [-4, 4], yRange: [-2, 12], curves, ...extra });

test('T8 函數圖不合格時拒收', () => {
  const { h, dir } = setup();
  expectReject(h, dir, [first(), graph(spec([{ expr: 'x^^2', color: 'blue' }])), choices()], /expr|x\^\^2/, 'x^^2');
  expectReject(h, dir, [first(), graph(spec([{ expr: '2x+3', color: 'blue' }])), choices()], /2\*x/, '2x+3');
  expectReject(h, dir, [first(), graph(spec([{ expr: 'sin x', color: 'blue' }])), choices()], /expr/, 'sin x');
  expectReject(h, dir, [first(), graph(spec([{ expr: '1e3*x', color: 'blue' }])), choices()], /expr/, '1e3*x');
  expectReject(h, dir, [first(), graph(spec([{ expr: 'x', color: 'blue' }], { xRange: [4, -4] })), choices()], /xRange/, 'xRange');
  expectReject(h, dir, [first(), graph(spec([{ expr: 'x', color: 'pink' }])), choices()], /color/, 'curve color');
  sendTurn(h, dir, [first(), graph(spec([{ expr: 'x^2', color: 'blue' }, { expr: '-x^2 + 2^-1 + sin(pi*x) - ln(e) + log(10) * sqrt(abs(.5)) / exp(0) + tan(0) + cos(0)', color: 'red', label: 'f' }], { points: [{ x: -1, y: 1 }, { x: 3, y: 9, label: 'B', hollow: true }] })), choices()]);
});

test('T9 沒寫教案就送一般回合拒收；先下課的收尾回合照收', () => {
  const h = makeHome();
  const dir = newLesson(h, 'no plan', { plan: false });
  const r = expectReject(h, dir, [first(), choices()], /教案|plan/, '沒教案');
  assert.equal(r.stdout, '');
  assert.equal(h.run(['end', dir]).status, 0);
  assert.deepEqual(sendTurn(h, dir, [say('今天先到這裡')], { final: true }), { turn: 1, count: 1 });
  assert.equal(commands(dir)[0].closing, true);
});

test('T45 同一個 id 的新內容收下，之後的標記依新內容比對', () => {
  const { h, dir } = setup();
  sendTurn(h, dir, [first('<p>舊的內容</p>'), choices()]);
  expectReject(h, dir, [write('intro', '<p>新的內容</p>'), hl('intro', '舊的內容'), choices()], /找不到要標的字/, '舊內容');
  sendTurn(h, dir, [write('intro', '<p>新的內容</p>'), hl('intro', '新的內容'), choices()]);
  sendTurn(h, dir, [hl('intro', '新的內容', 'yellow'), choices()]);
});

test('turn 的資料夾不存在時非 0', () => {
  const h = makeHome();
  const r = h.run(['turn', path.join(h.home, 'nope'), '-'], { input: jsonl([say('x'), choices()]) });
  assert.notEqual(r.status, 0);
  assert.equal(r.stdout, '');
});

test('T49 今日重點是 place 為 recap 的 note；圖不能放進那一欄', () => {
  const { h, dir } = setup();
  sendTurn(h, dir, [first(), { do: 'note', id: 'path', html: '<h3>今日重點</h3><ol><li>一</li></ol>', board: 'redis_arch', place: 'recap' }, choices()]);
  assert.equal(commands(dir)[1].place, 'recap');
  expectReject(h, dir, [diagram('d1', '<rect/>', { place: 'recap' }), choices()], /show 不能帶 place/, '圖放今日重點');
});

test('T50 結構圖 viewBox 0 0 W H：W 240–680、H 180–480；超出範圍拒收並寫出允許範圍', () => {
  const { h, dir } = setup();
  const d = (viewBox, id = 'd1') => ({ ...diagram(id, '<rect/>'), svg: svg('<rect/>', viewBox) });
  sendTurn(h, dir, [first(), d('0 0 400 300'), choices()]);
  for (const vb of ['0 0 200 300', '0 0 400 600', '10 0 400 300']) {
    expectReject(h, dir, [d(vb, 'd2'), choices()], /viewBox[^\n]*240[^\n]*680[^\n]*180[^\n]*480/, `viewBox ${vb}`);
  }
});

const pic = (id, extra = {}) => ({ do: 'show', id, as: 'picture', describe: '設計系統在中間，左邊接設計規範與元件庫，右邊接產品與團隊', caption: '設計系統連到四個地方', board: 'redis_arch', ...extra });

test('T48 插圖收下照原樣寫入；缺 describe、401 字、一回合兩張、第 7 張、放進板書欄都拒收', () => {
  const { h, dir } = setup();
  // 沒有 key 時插圖整批拒收；這裡測有 key 時的格式規則
  h.env.GEMINI_API_KEY = 'test-key-for-turn';
  const cmd = pic('p1');
  sendTurn(h, dir, [first(), cmd, choices()]);
  assert.deepEqual(commands(dir)[1], { ...cmd, turn: 1, n: 1, closing: false });
  expectReject(h, dir, [pic('p2', { describe: undefined }), choices()], /describe/, '缺 describe');
  expectReject(h, dir, [pic('p2', { describe: '   ' }), choices()], /describe/, 'describe 只有空白');
  expectReject(h, dir, [pic('p2', { describe: '畫'.repeat(401) }), choices()], /describe[^\n]*400/, 'describe 401 字');
  sendTurn(h, dir, [pic('p400', { describe: '畫'.repeat(400) }), choices()]);
  expectReject(h, dir, [pic('p2'), pic('p3'), choices()], /第 1、2 條（show）：一回合[^\n]*1 張/, '一回合兩張');
  expectReject(h, dir, [pic('p2', { place: 'body' }), choices()], /show 不能帶 place/, '放進板書欄');
  for (let i = 3; i <= 6; i++) sendTurn(h, dir, [pic(`p${i}`), choices()]);
  expectReject(h, dir, [pic('p7'), choices()], /第 1 條（show）：[^\n]*6 張/, '第 7 張');
});

test('T72 沒有生圖 key：插圖整批拒收、訊息叫老師改用 sketch；改成 sketch 收下；有 key 時收下', () => {
  const { h, dir } = setup();
  // makeHome 已把 HOME 指到暫存資料夾、拿掉 GEMINI_API_KEY 與假生圖服務：環境變數、設定檔都沒有 key
  const r = expectReject(h, dir, [first(), pic('p1'), choices()], /第 2 條（show）：沒有生圖 key/, '沒有 key');
  assert.match(r.stderr, /as:"sketch"/);
  sendTurn(h, dir, [first(), diagram('scene', '<rect x="1" y="1" width="10" height="10"/>'), choices()]);
  h.env.GEMINI_API_KEY = 'test-key-for-turn';
  sendTurn(h, dir, [pic('p1'), choices()]);
  assert.equal(commands(dir).filter((c) => c.as === 'picture').length, 1);
});

const LAYERS = '<g data-layer="外"><rect x="1" y="1" width="9" height="9"/><g data-layer="內"><rect/></g></g><g data-layer="右"><rect/></g>';

test('六種指令、四種圖各一條合格的：都收下，內容照原樣存', () => {
  const { h, dir } = setup();
  h.env.GEMINI_API_KEY = 'test-key-for-turn';
  const play = { do: 'show', id: 'play', as: 'play', board: 'redis_arch', caption: '拖拖看', height: 240, svg: svg(), html: '<script>board.onSet(() => {}); board.report({ a: 1 }, "甲 1");</script>', walk: [{ set: { a: 2, on: true, mode: '快' }, words: '調高看看。' }] };
  const turns = [
    [say('開始'), first('<p>快取在記憶體</p>'), diagram('sketch', LAYERS, { caption: '兩層', walk: [{ layer: '外', words: '先看外面。' }, { layer: '右', words: '再看右邊。' }] }), hl('intro', '快取'), { do: 'mark', on: 'intro', words: '記憶體', with: 'ring', color: 'blue' }, { do: 'rest', seconds: 0 }, { do: 'rest', seconds: 1.5 }, { do: 'rest', seconds: 10 }, choices(['繼續', '換個例子', '出題'])],
    [graph(spec([{ expr: 'x^2', color: 'green', label: 'f' }], { xLabel: 'x', yLabel: 'y', points: [{ x: 1, y: 1, label: 'A', hollow: true }] })), question('q1', '<p>哪一個？</p>'), choices(['A', 'B'], 'quiz')],
    [pic('picture'), play, question('q2', '<p>寫出理由</p>'), { ...choices(['先給我提示'], 'write'), task: '字'.repeat(60) }],
  ];
  turns.forEach((cmds, i) => {
    assert.deepEqual(sendTurn(h, dir, cmds), { turn: i + 1, count: cmds.length });
    assert.deepEqual(commands(dir).filter((c) => c.turn === i + 1), cmds.map((c, n) => ({ ...c, turn: i + 1, n, closing: false })));
  });
});

test('邊畫邊講：只有 sketch 和 play 能帶，layer 要是最外層分層、不重複，words 最多 120 字', () => {
  const { h, dir } = setup();
  const walk = (...steps) => [first(), diagram('d1', LAYERS, { walk: steps }), choices()];
  const step = (layer, words = '看這裡') => ({ layer, words });
  expectReject(h, dir, walk(step('內')), /第 2 條（show）：walk 第 1 項的 layer "內" 不是[^\n]*只有：外、右/, '內層');
  expectReject(h, dir, walk(step('外'), step('外')), /walk 第 2 項的 layer「外」重複/, '重複');
  expectReject(h, dir, walk(step('外', '字'.repeat(121))), /walk 第 1 項的 words 超過 120 字/, '121 字');
  expectReject(h, dir, walk({ layer: '外' }), /walk 第 1 項要有 words/, '沒有 words');
  expectReject(h, dir, walk(), /walk 要是非空陣列/, '空的');
  expectReject(h, dir, [first(), { ...graph(spec([{ expr: 'x', color: 'blue' }])), walk: [step('外')] }, choices()], /walk 只能用在 as 是 sketch 或 play/, 'plot 帶 walk');
  assert.equal(commands(dir).length, 0);
});

test('以 quiz、write 結尾要有題目；沒有就整回合拒收，next 可有可無', () => {
  const { h, dir } = setup();
  expectReject(h, dir, [first(), choices(['A', 'B'], 'quiz')], /about 是 quiz 的回合要有題目[^\n]*place 是 question/, 'quiz');
  expectReject(h, dir, [first(), choices(['先給我提示'], 'write')], /about 是 write 的回合要有題目/, 'write');
  expectReject(h, dir, [first(), question('q', ' '), choices(['A', 'B'], 'quiz')], /題目不能是空的/, '空的題目');
  sendTurn(h, dir, [first(), choices()]);
  sendTurn(h, dir, [question('q1'), choices()]);
  // 上一回合的題目不算這一回合的
  expectReject(h, dir, [say('再一題'), choices(['A', 'B'], 'quiz')], /要有題目/, '上一回合的不算');
  // 這回合沒有別的內容時，可以接在任何一塊白板下面，也可以自己開一塊
  sendTurn(h, dir, [question('q2'), choices(['A', 'B'], 'quiz')]);
  sendTurn(h, dir, [question('q3', '<p>？</p>', 'new', '新的一塊'), choices(['A', 'B'], 'quiz')]);
});

test('一回合兩塊題目、題目後面又放板書或圖：整回合拒收；後面可以有今日重點、標記、停頓、講稿和換掉舊內容', () => {
  const { h, dir } = setup();
  const quiz = choices(['A', 'B'], 'quiz');
  sendTurn(h, dir, [first('<p>舊的</p>'), diagram('d0', '<rect/>'), choices()]);
  expectReject(h, dir, [question('q1'), question('q2'), quiz], /第 2 條（note）：一回合只能有一塊題目（這回合已經有 q1）/, '兩塊題目');
  expectReject(h, dir, [question('q1'), diagram('d1', '<rect/>'), quiz], /第 2 條（show）：題目後面不能再放新的板書或圖/, '後面放圖');
  expectReject(h, dir, [question('q1'), write('b', '<p>b</p>'), quiz], /第 2 條（note）：題目後面不能再放新的板書或圖/, '後面放板書');
  expectReject(h, dir, [question('q1'), quiz, say('還有')], /ask 只能放在回合最後/, 'ask 後面');
  sendTurn(h, dir, [
    write('b', '<p>b</p>'), question('q1', '<p>選哪一個</p>'), { ...write('path', '<p>今日重點</p>'), place: 'recap' }, hl('q1', '選哪一個'), { do: 'rest', seconds: 1 }, say('想一下'),
    write('intro', '<p>新的</p>'), diagram('d0', '<circle r="3"/>'), quiz,
  ]);
});

test('同一個 id：換掉內容後 board 要一樣、圖的 as 可以換；題目不能沿用 id，也要跟這回合最後的板書或圖同一塊白板', () => {
  const { h, dir } = setup();
  const quiz = choices(['A', 'B'], 'quiz');
  sendTurn(h, dir, [first(), diagram('d1', '<rect/>'), write('o', '<p>o</p>', 'other', '另一塊'), choices()]);
  sendTurn(h, dir, [graph(spec([{ expr: 'x', color: 'blue' }]), 'd1'), choices()]);
  expectReject(h, dir, [diagram('d1', '<rect/>', { board: 'other' }), choices()], /id d1 已經是 redis_arch 白板上的 show[^\n]*do、board 都要一樣/, '圖換白板');
  sendTurn(h, dir, [question('q1'), quiz]);
  expectReject(h, dir, [question('q1', '<p>新的一題</p>'), quiz], /id q1 已經用過，每一題都要用新的 id/, '沿用題目的 id');
  expectReject(h, dir, [question('o', '<p>題目</p>', 'other'), quiz], /id o 已經用過/, '沿用板書的 id');
  expectReject(h, dir, [write('n1', '<p>n</p>'), question('q2', '<p>？</p>', 'other'), quiz], /題目的 board 要跟這回合最後一塊板書或圖一樣（redis_arch）/, '別塊白板');
  // 今日重點不算這回合的內容
  sendTurn(h, dir, [write('n2', '<p>n</p>', 'other'), { ...write('path', '<p>重點</p>'), place: 'recap' }, question('q2', '<p>？</p>', 'other'), quiz]);
});

test('分兩段送：題目與 ask 在後段才判斷，前段放過的題目也算；收尾回合不能有題目和 ask', () => {
  const { h, dir } = setup();
  const quiz = choices(['A', 'B'], 'quiz');
  sendTurn(h, dir, [first()], { part: true });
  expectReject(h, dir, [say('想一想'), quiz], /要有題目/, '兩段都沒有題目');
  expectReject(h, dir, [question('q0', '<p>？</p>', 'other', '別塊'), quiz], /題目的 board 要跟/, '跟前段的板書不同塊');
  sendTurn(h, dir, [question('q1')], { part: true });
  expectReject(h, dir, [question('q2'), quiz], /一回合只能有一塊題目/, '前段已經有題目');
  assert.deepEqual(sendTurn(h, dir, [quiz]), { turn: 1, count: 1 });
  assert.deepEqual(commands(dir).map((c) => [c.turn, c.n]), [[1, 0], [1, 1], [1, 2]]);
  h.run(['end', dir]);
  expectReject(h, dir, [say('整理'), question('q9')], /收尾回合不能有題目/, '收尾放題目', { final: true });
  expectReject(h, dir, [say('整理'), choices()], /收尾回合不能有 ask/, '收尾放 ask', { final: true });
  sendTurn(h, dir, [say('整理'), write('intro', '<p>重點</p>')], { final: true });
});
