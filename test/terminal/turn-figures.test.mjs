// 送出一回合：圖與插圖。T8、T48、T49、T50、T72。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { makeHome, newLesson, commands, jsonl, choices, write, question, say, sendTurn } from '../helpers.mjs';

const svg = (inner = '<rect x="1" y="1" width="10" height="10"/>', viewBox = '0 0 680 380') =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}">${inner}</svg>`;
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

const spec = (curves, extra = {}) => ({ xRange: [-4, 4], yRange: [-2, 12], curves, ...extra });

test('T8 函數圖不合格時拒收', () => {
  const { h, dir } = setup();
  expectReject(h, dir, [first(), graph(spec([{ expr: 'x^^2', color: 'blue' }])), choices()], /expr|x\^\^2/, 'x^^2');
  expectReject(h, dir, [first(), graph(spec([{ expr: '2x+3', color: 'blue' }])), choices()], /2\*x/, '2x+3');
  expectReject(h, dir, [first(), graph(spec([{ expr: 'sin x', color: 'blue' }])), choices()], /expr/, 'sin x');
  expectReject(h, dir, [first(), graph(spec([{ expr: '1e3*x', color: 'blue' }])), choices()], /expr/, '1e3*x');
  expectReject(h, dir, [first(), graph(spec([{ expr: 'x', color: 'blue' }], { xRange: [4, -4] })), choices()], /xRange/, 'xRange');
  expectReject(h, dir, [first(), graph(spec([{ expr: 'x', color: 'pink' }])), choices()], /color/, 'curve color');
  sendTurn(
    h, dir,
    [
      first(),
      graph(spec(
        [
          { expr: 'x^2', color: 'blue' },
          { expr: '-x^2 + 2^-1 + sin(pi*x) - ln(e) + log(10) * sqrt(abs(.5)) / exp(0) + tan(0) + cos(0)', color: 'red', label: 'f' },
        ],
        { points: [{ x: -1, y: 1 }, { x: 3, y: 9, label: 'B', hollow: true }] },
      )),
      choices(),
    ],
  );
});

test('T49 今日重點是 place 為 recap 的 note；圖不能放進那一欄', () => {
  const { h, dir } = setup();
  sendTurn(
    h, dir,
    [first(), { do: 'note', id: 'path', html: '<h3>今日重點</h3><ol><li>一</li></ol>', board: 'redis_arch', place: 'recap' }, choices()],
  );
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

const pic = (id, extra = {}) => ({
  do: 'show', id, as: 'picture', describe: '設計系統在中間，左邊接設計規範與元件庫，右邊接產品與團隊', caption: '設計系統連到四個地方', board: 'redis_arch', ...extra,
});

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
  const play = {
    do: 'show', id: 'play', as: 'play', board: 'redis_arch', caption: '拖拖看', height: 240, svg: svg(),
    html: '<script>board.onSet(() => {}); board.report({ a: 1 }, "甲 1");</script>',
    walk: [{ set: { a: 2, on: true, mode: '快' }, words: '調高看看。' }],
  };
  const turns = [
    [
      say('開始'), first('<p>快取在記憶體</p>'),
      diagram('sketch', LAYERS, { caption: '兩層', walk: [{ layer: '外', words: '先看外面。' }, { layer: '右', words: '再看右邊。' }] }),
      hl('intro', '快取'), { do: 'mark', on: 'intro', words: '記憶體', with: 'ring', color: 'blue' }, { do: 'rest', seconds: 0 },
      { do: 'rest', seconds: 1.5 }, { do: 'rest', seconds: 10 }, choices(['繼續', '換個例子', '出題']),
    ],
    [
      graph(spec(
        [{ expr: 'x^2', color: 'green', label: 'f' }], { xLabel: 'x', yLabel: 'y', points: [{ x: 1, y: 1, label: 'A', hollow: true }] },
      )),
      question('q1', '<p>哪一個？</p>'), choices(['A', 'B'], 'quiz'),
    ],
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
  expectReject(
    h, dir, [first(), { ...graph(spec([{ expr: 'x', color: 'blue' }])), walk: [step('外')] }, choices()], /walk 只能用在 as 是 sketch 或 play/,
    'plot 帶 walk',
  );
  assert.equal(commands(dir).length, 0);
});
