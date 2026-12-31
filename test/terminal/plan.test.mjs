// 送教案，以及下課前白板頁看得到教案的哪些部分：T3、T4。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { makeHome, newLesson, choices, question, sendTurn, plan, PLAN_PARTS, VALID_BLUEPRINT } from '../helpers.mjs';
import { startServer, request } from '../server-helpers.mjs';

const TITLES = Object.keys(PLAN_PARTS);
const section = (title, text = PLAN_PARTS[title]) => `## ${title}\n${text}\n`;
/** 每種不合格的教案，和錯誤訊息要說出的那一段。 */
const BAD = {
  ...Object.fromEntries(TITLES.map((t) => [
    `缺少「${t}」`, [TITLES.filter((x) => x !== t).map((x) => section(x)).join('\n'), new RegExp(`缺少段落「## ${t}」`)],
  ])),
  '「完整解答」是空的': [plan({ 完整解答: '  \n' }), /段落「## 完整解答」是空的/],
  '「查證來源」是空的': [plan({ 查證來源: '' }), /段落「## 查證來源」是空的/],
  '重複一段': [`${VALID_BLUEPRINT}\n${section('學完能做到什麼')}`, /段落「## 學完能做到什麼」出現 2 次/],
  '多一段': [`${VALID_BLUEPRINT}\n## 補充閱讀\n看書\n`, /多了段落「## 補充閱讀」/],
  '順序錯': [[TITLES[1], TITLES[0], ...TITLES.slice(2)].map((t) => section(t)).join('\n'), /順序不對：第 1 段要是「## 學完能做到什麼」，收到「## 從哪個問題開始」/],
  '標題前有文字': [`這是教案\n\n${VALID_BLUEPRINT}`, /第一個標題「## 學完能做到什麼」之前不能有文字/],
  '標題層級不對': [VALID_BLUEPRINT.replace('## 換個情境考你', '### 換個情境考你'), /缺少段落「## 換個情境考你」/],
};

test('T3 不合格的教案一律拒收、說出是哪一段、不產生 blueprint.md', () => {
  const h = makeHome();
  const dir = newLesson(h, 'plan', { plan: false });
  for (const [name, [text, pattern]] of Object.entries(BAD)) {
    const r = h.run(['plan', dir, '-'], { input: text });
    assert.notEqual(r.status, 0, name);
    assert.equal(r.stdout, '', name);
    assert.match(r.stderr, pattern, name);
    assert.ok(!fs.existsSync(path.join(dir, 'blueprint.md')), name);
  }
});

test('T3 已經有 blueprint.md 時送失敗的教案，原檔不變', () => {
  const h = makeHome();
  const dir = newLesson(h, 'plan');
  const file = path.join(dir, 'blueprint.md');
  const before = fs.readFileSync(file, 'utf8');
  for (const name of ['順序錯', '多一段', '「完整解答」是空的']) {
    assert.notEqual(h.run(['plan', dir, '-'], { input: BAD[name][0] }).status, 0, name);
    assert.equal(fs.readFileSync(file, 'utf8'), before, name);
  }
});

test('T4 合格的教案寫入、再送一份覆寫；也能從檔案讀', () => {
  const h = makeHome();
  const dir = newLesson(h, 'plan', { plan: false });
  const r = h.run(['plan', dir], { input: VALID_BLUEPRINT });
  assert.equal(r.status, 0, r.stderr);
  const file = path.join(dir, 'blueprint.md');
  assert.equal(fs.readFileSync(file, 'utf8'), VALID_BLUEPRINT);
  const second = VALID_BLUEPRINT.replace('美食街只有一個收銀台', '銀行只有一個櫃台');
  const src = path.join(dir, '..', 'bp2.md');
  fs.writeFileSync(src, second);
  assert.equal(h.run(['plan', dir, src]).status, 0);
  assert.equal(fs.readFileSync(file, 'utf8'), second);
});

test('「查證來源」寫別的句子不拒收', () => {
  const h = makeHome();
  const dir = newLesson(h, 'plan', { plan: false });
  assert.equal(h.run(['plan', dir, '-'], { input: plan({ 查證來源: '憑印象寫的' }) }).status, 0);
});

test('plan 的資料夾不存在時非 0', () => {
  const h = makeHome();
  const r = h.run(['plan', path.join(h.home, 'nope'), '-'], { input: VALID_BLUEPRINT });
  assert.notEqual(r.status, 0);
  assert.equal(r.stdout, '');
});

// ---- 下課前看得到什麼：終端機的白板頁和匯出的複習包 ----

/** 每一段放一個認得出來的記號，看哪幾段會送到畫面。 */
const MARKED = plan({
  學完能做到什麼: '看得懂快取（目標第一行）\n第二行的記號甲',
  從哪個問題開始: '記號乙',
  一路用的例子: '記號丙',
  講解順序和配圖: '記號丁',
  容易想錯的地方: '記號戊',
  換個情境考你: '記號己',
  查證來源: '- https://example.com/a\n講義.pdf\n未上網查證\n答案是記號庚\nhttps://example.com/b 記號辛',
  完整解答: '記號壬',
});
const MARKS = [...'甲乙丙丁戊己庚辛壬'].map((x) => `記號${x}`);

/** 開一堂課，看下課前後白板頁的教案和匯出的複習包各出現哪些記號。 */
async function visible(mode) {
  const h = makeHome();
  const source = path.join(h.home, '講義.pdf');
  fs.writeFileSync(source, 'x');
  const { dir } = JSON.parse(h.run(['new', '--title', '快取', '--mode', mode, '--source', source]).stdout);
  assert.equal(h.run(['plan', dir, '-'], { input: MARKED }).status, 0);
  sendTurn(h, dir, [question('q', '<p>哪一個？</p>', 's', '快取'), choices(['A', 'B'], 'quiz')]);
  const s = await startServer(h, dir);
  try {
    const look = async () => {
      const onPage = (await request(new URL('lesson', s.url))).json.blueprint;
      const r = h.run(['export', dir]);
      assert.equal(r.status, 0, r.stderr);
      const review = fs.readFileSync(r.stdout.trim(), 'utf8');
      const marksIn = (text) => MARKS.filter((m) => text.includes(m));
      assert.deepEqual(marksIn(review), marksIn(onPage), '複習包跟畫面一樣');
      return { onPage, marks: marksIn(onPage) };
    };
    const before = await look();
    assert.equal(h.run(['end', dir]).status, 0);
    return { before, after: await look() };
  } finally {
    await s.stop();
  }
}

test('T43 弄懂觀念的課：下課前就看得到整份教案，八個標題照順序', async () => {
  const { before, after } = await visible('topic');
  assert.equal(before.onPage, MARKED);
  assert.deepEqual(before.onPage.match(/^## .*$/gm), TITLES.map((t) => `## ${t}`));
  assert.equal(after.onPage, MARKED);
});

test('T45、T47 解一道題的課：下課前看不到完整解答，下課後看得到；匯出的複習包也一樣', async () => {
  const { before, after } = await visible('homework');
  assert.deepEqual(before.marks, MARKS.filter((m) => m !== '記號壬'));
  assert.match(before.onPage, /## 完整解答\n+下課後就看得到解答/);
  assert.equal(after.onPage, MARKED);
});

test('T46、T47 準備考試的課：下課前只有目標第一行和看得出是來源的行；匯出的複習包也一樣', async () => {
  const { before, after } = await visible('exam');
  assert.deepEqual(before.marks, []);
  assert.deepEqual(
    before.onPage.split('\n').filter(Boolean),
    ['## 學完能做到什麼', '看得懂快取（目標第一行）', '## 查證來源', '- https://example.com/a', '- 講義.pdf', '- 未上網查證', '下課後就看得到完整教案'],
  );
  assert.equal(after.onPage, MARKED);
});
