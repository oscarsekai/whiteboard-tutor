// 互動圖送出時的檢查（T113–T119）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeHome, newLesson, commands, jsonl, choices, question, say, sendTurn } from '../helpers.mjs';
import { startServer, openStream } from '../server-helpers.mjs';
import { interactive, placeholder, diagram, widgetHtml } from '../interactive-helpers.mjs';

const setup = () => {
  const h = makeHome();
  return { h, dir: newLesson(h) };
};
/** 送一回合要被整批拒收：第 2 條是互動圖，錯誤要寫出第幾條和原因。 */
function rejects({ h, dir }, cmds, patterns, { part = false } = {}) {
  const before = commands(dir).length;
  const r = h.run(['turn', dir, '-', ...(part ? ['--part'] : [])], { input: jsonl(cmds) });
  assert.notEqual(r.status, 0, `應拒收：${JSON.stringify(cmds).slice(0, 300)}`);
  assert.equal(r.stdout, '');
  for (const re of [patterns].flat()) assert.match(r.stderr, re);
  assert.equal(commands(dir).length, before, '拒收時不寫入');
}
const bad = (s, extra, re) => rejects(s, [say('看圖'), interactive('w', extra), choices()], [/第 2 條/, re]);

test('T113 欄位齊全的互動圖收下，指令紀錄的內容跟送的一樣', () => {
  const s = setup();
  const cmd = interactive('w', { walk: [{ set: { a: 50 }, words: '先把甲調高。' }, { set: { b: 5, mode: '快' }, words: '再把乙調低。' }] });
  sendTurn(s.h, s.dir, [say('看圖'), cmd, choices()]);
  assert.deepEqual(commands(s.dir)[1], { ...cmd, turn: 1, n: 1, closing: false });
});

test('T114 少必填欄位、height 超出範圍或不是整數、html 太長：整批拒收並寫出第幾條和欄位', () => {
  const s = setup();
  for (const f of ['html', 'height', 'svg', 'caption']) bad(s, { [f]: undefined }, new RegExp(f));
  for (const height of [239, 481, 300.5, '300']) bad(s, { height }, /height/);
  bad(s, { html: widgetHtml() + ' '.repeat(20001) }, /html[^\n]*20,?000/);
  bad(s, { caption: '  ' }, /caption/);
  bad(s, { svg: '<svg viewBox="0 0 10 10"></svg>' }, /viewBox/);
  sendTurn(s.h, s.dir, [interactive('lo', { height: 240, html: widgetHtml() + ' '.repeat(20000 - widgetHtml().length) }), choices()]);
  sendTurn(s.h, s.dir, [interactive('hi', { height: 480 }), choices()]);
});

test('T115 html 的內容檢查：禁用標籤、帶屬性的 script、語法錯誤、沒用到 board', () => {
  const s = setup();
  for (const tag of ['iframe', 'object', 'embed', 'link', 'meta', 'base', 'form']) {
    bad(s, { html: widgetHtml('', `<${tag}>`) }, new RegExp(`<${tag}>`));
    bad(s, { html: widgetHtml('', `<${tag.toUpperCase()} x="1">`) }, new RegExp(`<${tag}>`));
  }
  bad(s, { html: widgetHtml("const s = '<iframe src=x>';") }, /<iframe>/);
  bad(s, { html: widgetHtml('// </form>') }, /<form>/);
  bad(s, { html: widgetHtml('', '<script src="x.js"></script>') }, /script[^\n]*屬性/);
  bad(s, { html: widgetHtml('', '<script type="module">1</script>') }, /script[^\n]*屬性/);
  bad(s, { html: widgetHtml('let = = 1;') }, /第 1 段[^\n]*語法/);
  bad(s, { html: widgetHtml() + '<script>function (</script>' }, /第 2 段[^\n]*語法/);
  bad(s, { html: '<p>x</p><script>board.report({a:1}, "x"); board.onSet(() => {});' }, /<\/script>/);
  bad(s, { html: '<script>board.onSet(() => {})</script>' }, /board\.report/);
  bad(s, { html: '<script>board.report({a:1}, "x")</script>' }, /board\.onSet/);
  // 樣式、屬性值裡的 <!-- 不是註解，後面的 script 照樣要檢查
  bad(s, { html: '<style>/* <!-- */</style>' + widgetHtml('let = = 1;') }, /語法/);
  bad(s, { html: '<p title="<!--">x</p>' + widgetHtml('', '<script src="x.js"></script>') }, /屬性/);
  bad(s, { html: widgetHtml("const s = '<iframe' + ' src=x>';") }, /<iframe>/);
  // 比較式不是標籤
  sendTurn(
    s.h, s.dir,
    [interactive('cmp', { html: widgetHtml('const base = 2, link = 3, form = 4; if (1<base) {} if (1<link&&1<form) {}') }), choices()],
  );
  // 名字開頭相同的標籤不算
  sendTurn(
    s.h, s.dir,
    [
      interactive(
        'ok',
        {
          html: widgetHtml(
            '', '<svg viewBox="0 0 9 9"><defs><linearGradient id="g"/></defs><metadata/></svg><!-- <script src="x"></script> 不會執行 -->',
          ),
        },
      ),
      choices(),
    ],
  );
});

test('T116 play 的 walk：1–4 項、set 是合格的數值、words 有字且不超過 120 字', () => {
  const s = setup();
  const ok = { set: { a: 1 }, words: '好' };
  bad(s, { walk: [] }, /walk/);
  bad(s, { walk: Array(5).fill(ok) }, /walk[^\n]*4/);
  bad(s, { walk: ok }, /walk/);
  bad(s, { walk: [null] }, /walk 第 1 項/);
  bad(s, { walk: [ok, { set: {}, words: '好' }] }, /walk 第 2 項[^\n]*set/);
  for (const v of [[1], { x: 1 }, null]) bad(s, { walk: [{ set: { a: v }, words: '好' }] }, /set/);
  bad(s, { walk: [{ set: [1], words: '好' }] }, /set/);
  bad(s, { walk: [{ words: '好' }] }, /set/);
  bad(s, { walk: [{ set: { a: 'x'.repeat(2000) }, words: '好' }] }, /set[^\n]*2,?000/);
  bad(s, { walk: [{ set: { a: 1 }, words: '字'.repeat(121) }] }, /120/);
  bad(s, { walk: [{ set: { a: 1 }, words: ' ' }] }, /walk 第 1 項要有 words/);
  sendTurn(s.h, s.dir, [interactive('w', { walk: Array(4).fill({ set: { a: 1, b: true, c: 'x' }, words: '字'.repeat(120) }) }), choices()]);
});

test('T117 每回合 1 個、每堂課 3 個；改寫不受每堂課的限制，但算進這回合', () => {
  const s = setup();
  rejects(s, [interactive('w1'), interactive('w2'), choices()], /第 1、2 條（show）：一回合最多 1 /);
  for (const id of ['w1', 'w2', 'w3']) sendTurn(s.h, s.dir, [interactive(id), choices()]);
  rejects(s, [interactive('w4'), choices()], /一堂課最多 3 /);
  rejects(s, [interactive('w1'), interactive('w4'), choices()], /一回合最多 1 /);
  sendTurn(s.h, s.dir, [interactive('w1', { caption: '改寫' }), diagram('d'), choices()]);
  // 改寫成別種圖也不退回
  sendTurn(s.h, s.dir, [diagram('w1'), choices()]);
  rejects(s, [interactive('w4'), choices()], /一堂課最多 3 /);
  sendTurn(s.h, s.dir, [interactive('w1'), choices()]);
});

test('T117b 跨兩段算同一回合', () => {
  const s = setup();
  sendTurn(s.h, s.dir, [interactive('w1')], { part: true });
  rejects(s, [interactive('w2'), choices()], /一回合最多 1 /);
  sendTurn(s.h, s.dir, [interactive('w1'), choices()]);
});

test('T118 占位換成互動圖算 1 張；換成結構圖不算張數', () => {
  const s = setup();
  sendTurn(s.h, s.dir, [say('先看字'), placeholder('w1')], { part: true });
  sendTurn(s.h, s.dir, [interactive('w1'), choices()]);
  sendTurn(s.h, s.dir, [placeholder('d1')], { part: true });
  sendTurn(s.h, s.dir, [diagram('d1'), choices()]);
  for (const id of ['w2', 'w3']) {
    sendTurn(s.h, s.dir, [placeholder(id)], { part: true });
    sendTurn(s.h, s.dir, [interactive(id), choices()]);
  }
  rejects(s, [interactive('w4'), choices()], /一堂課最多 3 /);
  rejects(s, [placeholder('w4')], /一堂課最多 3 /, { part: true });
});

test('T119 占位：只在前段、不帶多的欄位、用沒出現過的 id、後段要換上', () => {
  const s = setup();
  rejects(s, [placeholder(), choices()], [/第 1 條/, /前段/]);
  for (const f of ['html', 'svg', 'height', 'walk']) rejects(
    s, [placeholder('w', { [f]: interactive()[f] ?? [{ set: { a: 1 }, words: '好' }] })], new RegExp(`占位[^\\n]*${f}`), { part: true },
  );
  rejects(s, [placeholder('w', { caption: undefined })], /caption/, { part: true });
  rejects(s, [placeholder('w', { soon: false })], /soon/, { part: true });
  rejects(s, [diagram('w', { soon: true })], /soon/, { part: true });
  rejects(s, [placeholder('w'), placeholder('w2')], /一回合最多 1 /, { part: true });
  sendTurn(s.h, s.dir, [diagram('old'), choices()]);
  rejects(s, [placeholder('old')], /old[^\n]*出現過/, { part: true });
  sendTurn(s.h, s.dir, [say('先看字'), placeholder('w')], { part: true });
  rejects(s, [placeholder('w')], /出現過/, { part: true });
  rejects(s, [say('沒換上'), choices()], /占位 w/);
  rejects(
    s,
    [
      {
        do: 'show', id: 'w', as: 'plot', plot: { xRange: [0, 1], yRange: [0, 1], curves: [{ expr: 'x', color: 'blue' }] },
        board: 'redis_arch',
      },
      choices(),
    ],
    /只能換成 play 或 sketch/,
  );
  // 退的只有後段：前段已經播出，補送後正常
  assert.deepEqual(commands(s.dir).filter((c) => c.turn === 2).map((c) => c.do), ['say', 'show']);
  assert.deepEqual(sendTurn(s.h, s.dir, [interactive('w'), choices()]), { turn: 2, count: 2 });
});

test('T67 新白板先送占位帶標題，後段沿用；題目和換上占位的順序不限；白板頁先收到占位再收到完整的圖', async () => {
  const s = setup();
  const server = await startServer(s.h, s.dir);
  const stream = openStream(server.url);
  try {
    await stream.until(1);
    rejects(s, [placeholder('w', { title: undefined })], /第一次出現，要帶 title/, { part: true });
    sendTurn(s.h, s.dir, [say('先看字'), placeholder('w')], { part: true });
    const quiz = choices(['A', 'B'], 'quiz');
    rejects(s, [question('q'), quiz], /占位 w 還沒換上/);
    rejects(s, [question('q'), interactive('w', { title: undefined, height: 1 }), quiz], /第 2 條（show）：height/);
    sendTurn(s.h, s.dir, [question('q'), interactive('w', { title: undefined }), quiz]);
    const got = (await stream.until(6)).slice(1);
    assert.deepEqual(got.map((m) => m.event), Array(5).fill('command'));
    assert.deepEqual(got.filter((m) => m.data.id === 'w').map((m) => [m.data.n, m.data.soon ?? false]), [[1, true], [3, false]]);
  } finally {
    stream.close();
    await server.stop();
  }
});

test('T119b 前段送了占位、後段沒來就下課：仍能送收尾回合', () => {
  const s = setup();
  sendTurn(s.h, s.dir, [say('先看字'), placeholder('w')], { part: true });
  s.h.run(['end', s.dir]);
  sendTurn(s.h, s.dir, [say('收尾')], { final: true });
});
