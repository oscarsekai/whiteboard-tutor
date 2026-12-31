// 準備考試的課下課前藏起題目和答案；考題的字母選項不重複編號：E1–E6、Q1、Q2。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { choices, plan, question, sendTurn, say, write } from '../helpers.mjs';
import { startServer } from '../server-helpers.mjs';
import { attach, closeBrowser, withHome } from '../home-helpers.mjs';
import { plainTurn, until } from '../fake-teacher.mjs';
import { letteredList, parseBoard } from '../../shared/board/board.ts';

after(closeBrowser);

/** 真的 AI 開的準備考試課：題目和答案散在各段，有的段落還接著第二行。 */
const EXAM_BLUEPRINT = plan({
  學完能做到什麼: '考前分得出 B+Tree 與雜湊索引各適合哪種查詢\n- 附帶的診斷題：範圍查詢選哪一種？答案 B',
  從哪個問題開始: '診斷題 1 的答案是 C',
  一路用的例子: '題目情境：訂單表要查 2024 年的訂單',
  講解順序和配圖: '- 紅色是瓶頸，藍色是核心，綠色是資料流\n- 重點 1 診斷題：WHERE id = 5 用哪種索引最快？答案 C',
  容易想錯的地方: '「雜湊索引也能排序」：總驗收題答案 D',
  換個情境考你: '雜湊索引撐得住 ORDER BY 嗎？答案 A',
  查證來源: 'https://dev.mysql.com/doc/\n- 考前筆記.txt\n官方文件第三章說 https://dev.mysql.com/x 的答案 E\n沒附上的講義.pdf\n未上網查證',
  完整解答: '最後 3 題的答案：A、C、B',
});
const NOTE = '下課後就看得到完整教案';
/** materials：這堂課附上的、教案也列出來的教材名稱。 */
const outline = (...materials) =>
  [
    '## 學完能做到什麼',
    '考前分得出 B+Tree 與雜湊索引各適合哪種查詢',
    '',
    '## 查證來源',
    '- https://dev.mysql.com/doc/',
    ...materials.map((m) => `- ${m}`),
    '- 未上網查證',
    '',
    NOTE,
  ].join('\n');
const SECRETS = ['答案 B', '答案 C', '答案是 C', '答案：A', '答案 D', '答案 A', '答案 E', '診斷題', '題目情境', '瓶頸', '沒附上的講義', '完整解答', '換個情境考你'];
const HIDDEN_DETAIL = '老師程式的訊息可能寫著考題或答案，下課前不顯示。';
const examTeacher = { plan: (call) => call.say(EXAM_BLUEPRINT) };

const post = (home, id, event) => home.api('POST', `/api/lessons/${id}/events`, event);
const planOf = async (home, id) => (await home.api('GET', `/api/lessons/${id}`)).json.blueprint;
const reviewOf = async (home, id) => (await home.api('GET', `/api/lessons/${id}/review`)).text;
/** 按「教案」，回傳面板上的字；看完關掉。 */
const panelText = async (page) => {
  await page.getByRole('button', { name: '教案', exact: true }).click();
  const text = await page.locator('.wb-panel.is-open pre').innerText();
  await page.locator('.wb-panel').getByRole('button', { name: '關閉' }).click();
  return text;
};
const assertOutline = (plan, where, expected = outline()) => {
  assert.equal(plan.trim(), expected, `${where}：只有目標的第一行、來源和說明`);
  for (const s of SECRETS) assert.ok(!plan.includes(s), `${where}：沒有「${s}」`);
};

test('E1、E2、E4 準備考試的課：下課前 API、教案面板與從頭重播只有目標和來源；下課後完整，複習包也有；再繼續上又收起來；老師一直收到完整的', () => withHome({ teacher: examTeacher }, async (home) => {
  const id = await home.start('資料庫索引', { mode: 'exam' });
  await home.whenStatus(id, 'ready');
  assertOutline(await planOf(home, id), 'API');
  const page = await home.page(`/lessons/${id}`);
  await page.getByRole('button', { name: '繼續上課' }).waitFor();
  assertOutline(await panelText(page), '教案面板');

  await post(home, id, { kind: 'end' });
  await home.whenStatus(id, 'done');
  assert.equal(await planOf(home, id), EXAM_BLUEPRINT);
  assert.ok((await reviewOf(home, id)).includes('總驗收題答案 D'), '複習包');
  await page.reload();
  assert.ok((await panelText(page)).includes('總驗收題答案 D'), '下課後的教案面板');

  await post(home, id, { kind: 'reopen' });
  assertOutline(await planOf(home, id), '按了再繼續上');
  await post(home, id, { kind: 'ask', type: 'chat', text: '再考一題' });
  await home.whenStatus(id, 'ready');
  assertOutline(await planOf(home, id), '又上了一回合');
  await page.reload();
  await page.getByRole('button', { name: '從頭重播' }).click();
  assertOutline(await panelText(page), '從頭重播');

  const turns = home.teacher.calls.filter((c) => ['turn', 'final'].includes(c.step));
  assert.equal(turns.length, 3);
  for (const c of turns) assert.ok(c.prompt.includes(EXAM_BLUEPRINT.trim()), `${c.step}：老師收到完整的教案`);
}));

test('E4 準備考試的課：上網查證的標示與來源清單照舊', () => withHome({
  teacher: { plan(call) {
    const use = (id, name, input) => call.event({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name, input }] } });
    use('s', 'WebSearch', { query: '查資料' });
    call.event({
      type: 'user',
      message: {
        content: [
          {
            type: 'tool_result',
            tool_use_id: 's',
            content: `Links: ${JSON.stringify([{ title: '一頁', url: 'https://dev.mysql.com/doc/' }])}`,
          },
        ],
      },
    });
    call.say(EXAM_BLUEPRINT);
  } },
}, async (home) => {
  const id = await home.start('資料庫索引', { mode: 'exam' });
  const l = await home.whenStatus(id, 'ready');
  assert.deepEqual([l.verified, l.webSources], ['verified', ['https://dev.mysql.com/doc/']]);
}));

test('E3 準備考試的課：老師把教案吐出來而停下，原因裡沒有題目和答案', () =>
  withHome({ teacher: { ...examTeacher, turn: (call) => call.say(EXAM_BLUEPRINT.replace(/^## .*$/gm, '')) } }, async (home) => {
    const id = await home.start('資料庫索引', { mode: 'exam' });
    const { error } = await home.whenStatus(id, 'not_ready');
    assert.deepEqual(error, { code: 'no_content', detail: HIDDEN_DETAIL });
    const res = await home.api('GET', `/api/lessons/${id}`);
    for (const s of SECRETS) assert.ok(!res.text.includes(s), `API：沒有「${s}」`);
  }));

test('E3 終端機開的準備考試課：白板頁、首頁與還沒下課就停掉時留下的複習包都只有目標和來源；下課後都完整', () => withHome({}, async (home) => {
  const { dir } = JSON.parse(home.h.run(['new', '--title', '考前複習', '--mode', 'exam']).stdout);
  assert.equal(home.h.run(['plan', dir, '-'], { input: EXAM_BLUEPRINT }).status, 0);
  sendTurn(home.h, dir, plainTurn(1));
  const id = path.basename(dir);
  const review = () => fs.readFileSync(path.join(dir, 'review.html'), 'utf8');
  const onBoard = async (server) => (await (await fetch(new URL('lesson', server.url))).json()).blueprint;

  let server = await startServer(home.h, dir);
  try {
    assertOutline(await onBoard(server), '白板頁');
    assertOutline(await planOf(home, id), '首頁');
    await server.stop();
    for (const s of ['總驗收題答案 D', '題目情境']) assert.ok(!review().includes(s), `還沒下課的複習包：沒有「${s}」`);

    server = await startServer(home.h, dir);
    assert.equal(home.h.run(['end', dir]).status, 0);
    sendTurn(home.h, dir, plainTurn(2).slice(0, 2), { final: true });
    assert.equal(await onBoard(server), EXAM_BLUEPRINT);
  } finally {
    await server.stop();
  }
  assert.ok(review().includes('總驗收題答案 D'), '下課後的複習包');
  await until(async () => (await planOf(home, id)) === EXAM_BLUEPRINT, '首頁也看得到');
}));

test('E5 解題課只收起解答、弄懂觀念的課完整，跟以前一樣', () => withHome({ teacher: examTeacher }, async (home) => {
  const topic = await home.start('資料庫索引', { mode: 'topic' });
  await home.whenStatus(topic, 'ready');
  assert.equal(await planOf(home, topic), EXAM_BLUEPRINT);
  const homework = await home.start('資料庫索引', { mode: 'homework' });
  await home.whenStatus(homework, 'ready');
  const plan = await planOf(home, homework);
  assert.ok(!plan.includes('最後 3 題的答案'), '解答收起來');
  assert.ok(plan.includes('總驗收題答案 D') && plan.includes('題目情境'), '其他段落照常');
}));

test('E6、Q2 老師收到的規定：準備考試的課不把題目或答案寫進目標與來源；出題前不說出答案', () => withHome({}, async (home) => {
  await home.whenStatus(await home.start('資料庫索引', { mode: 'exam' }), 'ready');
  const rules = home.teacher.of('plan')[0].prompt;
  assert.match(rules, /\| 準備考試 \| 「學完能做到什麼」的第一行，以及「查證來源」裡整行是網址、教材名稱或「未上網查證」的行 \|/);
  assert.match(rules, /準備考試的課，「學完能做到什麼」和「查證來源」不寫題目或答案/);
  assert.match(home.teacher.of('turn')[0].prompt, /出考題的那一回合，出題前的講稿與板書不能說出這題的答案/);
}));

test('Q1 字母開頭的有序清單：每一項都依序以 A.、B. 這類字母開頭才算；一般有序清單不算', () => {
  const ol = (html) => parseBoard(html).root.children[0];
  assert.ok(letteredList(ol('<ol><li>A. 雜湊</li><li>B. B+Tree</li><li>C. 都可以</li></ol>')));
  assert.ok(letteredList(ol('<ol>\n  <li><b>A.</b> 雜湊</li>\n  <li>B、B+Tree</li>\n</ol>')), '粗體、頓號、清單之間的換行');
  assert.ok(letteredList(ol('<ol><li>(a) 雜湊</li><li>b) B+Tree</li></ol>')), '小寫、括號');
  assert.ok(!letteredList(ol('<ol><li>先查索引</li><li>再回表</li></ol>')), '一般清單');
  assert.ok(!letteredList(ol('<ol><li>A. 雜湊</li><li>C. B+Tree</li></ol>')), '跳號');
  assert.ok(!letteredList(ol('<ol><li>A. 雜湊</li><li>再回表</li></ol>')), '只有一項有字母');
  assert.ok(!letteredList(ol('<ol><li>Apple 的索引</li><li>Banana 的索引</li></ol>')), '只是英文字開頭');
  assert.ok(!letteredList(ol('<ol></ol>')), '空的');
  assert.ok(!letteredList(ol('<ul><li>A. 雜湊</li><li>B. B+Tree</li></ul>')), '無序清單本來就沒有編號');
});

test('Q1 畫面：字母開頭的有序清單不顯示數字，一般有序清單照舊；上課頁、從頭重播、複習包都一樣', () => withHome({
  teacher: { turn: (call) => call.commands([
    say('先考一題'),
    write('steps', '<ol><li>先查索引</li><li>再回表</li></ol>', 'idx', '索引'),
    question('quiz', '<p>範圍查詢用哪一種？</p><ol><li>A. 雜湊</li><li>B. B+Tree</li></ol>', 'idx'),
    choices(['A', 'B'], 'quiz'),
  ]) },
}, async (home) => {
  const id = await home.start('資料庫索引', { mode: 'exam' });
  const { total } = await home.whenStatus(id, 'ready');
  await home.api('PUT', `/api/lessons/${id}/seen`, { seen: total });
  const markers = (page, el) => page.locator(`[data-id="${el}"] ol`).evaluate((ol) => getComputedStyle(ol).listStyleType);
  const look = async (page, where) => {
    await page.locator('[data-id="steps"] ol').waitFor();
    assert.equal(await markers(page, 'quiz'), 'none', `${where}：字母選項不加數字`);
    assert.equal(await markers(page, 'steps'), 'decimal', `${where}：一般清單照舊`);
  };
  const page = await home.page(`/lessons/${id}`);
  await look(page, '上課頁');
  await page.getByRole('button', { name: '從頭重播' }).click();
  await page.getByRole('button', { name: '結束重播' }).waitFor();
  await look(page, '從頭重播');
  await post(home, id, { kind: 'end' });
  await home.whenStatus(id, 'done');
  const file = path.join(home.h.home, 'downloaded.html');
  fs.writeFileSync(file, await reviewOf(home, id));
  const review = await page.context().newPage();
  await review.goto(`${pathToFileURL(file).href}?cps=1000&wcps=1000`);
  await look(review, '複習包');
}));

test('E1 附上的教材名稱看得到：首頁附的、終端機開課時給的都算，沒附上的不算', () => withHome({ teacher: examTeacher }, async (home) => {
  const id = await home.start('資料庫索引', { mode: 'exam', materialIds: [attach(home, { kind: 'text', name: '考前筆記.txt', text: '內容' })] });
  await home.whenStatus(id, 'ready');
  assertOutline(await planOf(home, id), '首頁附的', outline('考前筆記.txt'));

  const note = path.join(home.h.home, '考前筆記.txt');
  fs.writeFileSync(note, '內容');
  const { dir } = JSON.parse(home.h.run(['new', '--title', '考前複習', '--mode', 'exam', '--source', note]).stdout);
  assert.equal(home.h.run(['plan', dir, '-'], { input: EXAM_BLUEPRINT }).status, 0);
  assertOutline(await planOf(home, path.basename(dir)), '終端機給的', outline('考前筆記.txt'));
}));
