// 上課頁與重播：側欄項目、課名、題目自成一段、點白板發問、完整的一堂課；兩頁的顏色與首頁課程紀錄欄的寬度：設計 T1–T5、T7、T8、T41、T43、T48、T57、T65。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { assertQuestion, rect, sideItems } from '../../browser.mjs';
import { choices, PLAN_PARTS, plan, question, say, write } from '../../helpers.mjs';
import { closeBrowser, withHome } from '../../home-helpers.mjs';
import { plainTurn, until } from '../../fake-teacher.mjs';

after(closeBrowser);

const button = (page, name) => page.getByRole('button', { name, exact: true });
const post = (home, id, event) => home.api('POST', `/api/lessons/${id}/events`, event);
const noSideScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
/** 改這堂課存下的上課狀態。 */
const patchHome = (home, id, over) => {
  const file = path.join(home.lessonDir(id), 'home.json');
  fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), ...over }));
};
const answered = async (home, id, event, turns) => {
  assert.ok((await post(home, id, event)).status < 300);
  await until(async () => (await home.lesson(id)).turns === turns, `第 ${turns} 回合`);
  await home.whenStatus(id, 'ready');
};
const finish = async (home, id) => {
  await post(home, id, { kind: 'end' });
  await home.whenStatus(id, 'done');
};

test('設計 T1、T2、T4、T8 上課頁與重播頁的側欄項目；兩頁共用開關；再繼續上多一項下載上一次的複習包；課名跟按鈕中線一致', () => withHome({}, async (home) => {
  const id = await home.start('季風');
  await home.whenStatus(id, 'ready');
  patchHome(home, id, { verified: 'verified', webSources: ['https://example.com/monsoon'] });
  const page = await home.page(`/lessons/${id}`, { width: 1440 });
  await button(page, '繼續上課').click();
  await page.locator('.wb-choice').first().waitFor();
  await until(async () => (await sideItems(page)).includes('從頭重播'), '從頭重播');
  assert.deepEqual(await sideItems(page), ['← 首頁', '這堂課的白板', '白板', '這堂課', '模型', '從頭重播', '查證來源 1']);

  const middle = (r) => (r.top + r.bottom) / 2;
  const title = page.locator('.wb-top-left span', { hasText: '季風' });
  const at = middle(await title.evaluate((el) => el.getBoundingClientRect().toJSON()));
  for (const sel of ['.wb-side-btn', '.wb-zoom', '.wb-end'])
    assert.ok(Math.abs(middle(await rect(page, sel)) - at) <= 1, `課名和 ${sel} 的中線：${at}`);

  await button(page, '從頭重播').click();
  await button(page, '結束重播').waitFor();
  assert.deepEqual(await sideItems(page), ['← 首頁', '這堂課的白板', '白板', '這堂課', '查證來源 1']);
  await button(page, '收起側欄').click();
  await button(page, '結束重播').click();
  await button(page, '打開側欄').waitFor();
  assert.equal((await rect(page, '.wb-viewport')).left, 0, '上課頁跟著收起');
  await page.reload();
  await button(page, '打開側欄').click();

  await button(page, '繼續上課').click();
  await page.locator('.wb-choice').first().waitFor();
  await finish(home, id);
  await button(page, '再繼續上').click();
  await page.getByPlaceholder('輸入訊息').fill('冬天呢？');
  await page.getByPlaceholder('輸入訊息').press('Enter');
  await page.locator('[data-id="t2"]').waitFor();
  await page.getByRole('link', { name: '下載上一次的複習包' }).waitFor();
  await button(page, '從頭重播').waitFor(); // 老師寫完這一回合才有
  assert.deepEqual(await sideItems(page), ['← 首頁', '這堂課的白板', '白板', '這堂課', '模型', '從頭重播', '下載上一次的複習包', '查證來源 1']);

  await page.getByRole('link', { name: '← 首頁' }).click();
  await page.getByRole('textbox', { name: '想學什麼' }).waitFor();
}));

const SKETCH =
  '<svg viewBox="0 0 400 300">' +
  '<g data-layer="讀"><rect x="20" y="20" width="150" height="90" fill="none" stroke="#2563A8" stroke-width="3"/></g>' +
  '<g data-layer="寫"><rect x="220" y="20" width="150" height="90" fill="none" stroke="#B4472A" stroke-width="3"/></g></svg>';
const WORK = 'x = 7\n因為 10 - 3 = 7';
/** 一堂解題課：板書、邊畫邊講的圖、標記、考題、請學習者寫。 */
const TURNS = [
  [say('先看資料在哪裡'), write('a', '<p>資料放在<span style="color:#2563A8">記憶體</span></p><p>讀取很快</p>', 'board', '單執行緒'),
    { do: 'mark', on: 'a', words: '記憶體', with: 'marker', color: 'yellow' },
    { do: 'mark', on: 'a', words: '讀取很快', with: 'ring', color: 'red' },
    {
      do: 'show',
      id: 'd',
      board: 'board',
      as: 'sketch',
      caption: '讀寫兩層',
      svg: SKETCH,
      walk: [
        { layer: '讀', words: '先畫讀取' },
        { layer: '寫', words: '再畫寫入' },
      ],
    },
    question('q1', '<p>瓶頸最可能在哪裡？</p>', 'board'), choices(['網路', '運算'], 'quiz')],
  [
    say('換你算'),
    write('b', '<p>x + 3 = 10</p>', 'board'),
    question('q2', '<p>x 是多少？</p>', 'board'),
    { ...choices(['先給我提示'], 'write'), task: '寫出你的算式' },
  ],
  plainTurn(3).map((c) => (c.do === 'note' ? { ...c, title: '單執行緒' } : c)),
];

test('設計 T5、T7、T41、T48 一堂完整的課：上課頁、重播、複習包都看得到板書、圖、標記、選過的、寫過的，題目自成一段；點板書發問帶三個欄位；解題課下課前沒有解答', async () => {
  let n = 0;
  await withHome(
    {
      teacher: {
        turn: (call) => call.commands(TURNS[n++] ?? plainTurn(n).map((c) => (c.do === 'note' ? { ...c, title: '單執行緒' } : c))),
      },
    },
    async (home) => {
      const id = await home.start('單執行緒做得完嗎', { mode: 'homework' });
      await home.whenStatus(id, 'ready');
      await answered(home, id, { kind: 'answer', turn: 1, optionIndex: 0 }, 2);
      await answered(home, id, { kind: 'ask', type: 'chat', text: WORK, forTurn: 2 }, 3);
      const page = await home.page(`/lessons/${id}`, { width: 1440 });
      await button(page, '繼續上課').click();
      await page.locator('.wb-choice').first().waitFor();

      const content = async (p, label) => {
        await p.locator('[data-id="q2"]').waitFor();
        await until(async () => (await p.locator('.wb-pen, .wb-unrev').count()) === 0, `${label}：寫完、畫完`);
        assert.equal(await p.locator('[data-id="a"] .wb-hl-yellow').innerText(), '記憶體', label);
        assert.equal(await p.locator('[data-id="a"] .wb-circ-target').innerText(), '讀取很快', label);
        assert.equal(await p.locator('[data-id="a"] .wb-ann path').getAttribute('stroke'), '#B4472A', label);
        assert.deepEqual(
          await p.locator('[data-id="d"] svg [data-layer]').evaluateAll((els) => els.map((e) => getComputedStyle(e).opacity)),
          ['1', '1'],
          `${label}：兩層都畫好`,
        );
        for (const [q, above] of [
          ['q1', ['a', 'd']],
          ['q2', ['b']],
        ])
          await assertQuestion(p, q, above, label);
      };
      await content(page, '上課頁');

      const panel = async (p) => {
        await button(p, '教案').click();
        const text = await p.locator('.wb-panel.is-open pre').innerText();
        await p.locator('.wb-panel').getByRole('button', { name: '關閉' }).click();
        return text;
      };
      const before = await panel(page);
      assert.ok(!before.includes('100000 × 0.01ms') && before.includes('下課後就看得到解答'), '下課前沒有解答');

      // 點板書發問：老師收到點到的那一塊
      await page.locator('[data-id="t3"]').click();
      await page.locator('.wb-bubble button', { hasText: '舉個例子' }).click();
      await until(async () => (await home.lesson(id)).turns === 4, '第 4 回合');
      const events = fs.readFileSync(path.join(home.lessonDir(id), 'events.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
      assert.deepEqual(events.findLast((e) => e.type === 'item').target, { board: 'board', id: 't3', excerpt: '第 3 塊板書' });
      await home.whenStatus(id, 'ready');

      /** 從頭播一次：選過的有標記、寫過的看得到，最後內容都在。 */
      const replayed = async (p, label) => {
        await p.locator('.wb-choice.is-chosen', { hasText: '網路' }).waitFor();
        await p.locator('.wb-wrote').waitFor();
        const wrote = await p.locator('.wb-wrote').innerText();
        assert.ok(wrote.includes(WORK) && wrote.includes('寫出你的算式'), `${label}：${wrote}`);
        await content(p, label);
      };
      await button(page, '從頭重播').click();
      await replayed(page, '重播');
      await button(page, '結束重播').click();

      await finish(home, id);
      await button(page, '教案').waitFor();
      assert.ok((await panel(page)).includes('100000 × 0.01ms'), '下課後看得到解答');
      const review = await home.page();
      await review.goto(`${pathToFileURL(path.join(home.lessonDir(id), 'review.html')).href}?cps=1000&wcps=1000`);
      await replayed(review, '複習包');
    });
});

test('設計 T43 弄懂觀念的課按「教案」：八個白話標題，順序照規定', () => withHome({ teacher: { plan: (call) => call.say(plan()) } }, async (home) => {
  const id = await home.start('季風');
  await home.whenStatus(id, 'ready');
  const page = await home.page(`/lessons/${id}`);
  await button(page, '教案').click();
  const text = await page.locator('.wb-panel.is-open pre').innerText();
  assert.deepEqual(text.split('\n').filter((l) => l.startsWith('#')), Object.keys(PLAN_PARTS).map((t) => `## ${t}`));
  assert.deepEqual(Object.keys(PLAN_PARTS), ['學完能做到什麼', '從哪個問題開始', '一路用的例子', '講解順序和配圖', '容易想錯的地方', '換個情境考你', '查證來源', '完整解答']);
}));

test('設計 T57 首頁課程紀錄欄：1440 寬約 380px、輸入框沒被蓋住；900 寬縮到 290px；860 寬以下蓋在頁面上仍是 290px；都沒有左右捲動', () => withHome({}, async (home) => {
  const id = await home.start('季風');
  await home.whenStatus(id, 'ready');
  const page = await home.page('/', { width: 1440 });
  const records = page.getByRole('complementary', { name: '課程紀錄' });
  await records.getByRole('link', { name: /季風/ }).waitFor();
  const width = async () => (await records.boundingBox()).width;
  const inputUncovered = async () => {
    const [side, box] = [await records.boundingBox(), await page.getByRole('textbox', { name: '想學什麼' }).boundingBox()];
    return box.x >= side.x + side.width && box.x + box.width <= page.viewportSize().width;
  };
  assert.ok(Math.abs(await width() - 380) <= 2, `1440：${await width()}`);
  assert.ok(await inputUncovered(), '1440：輸入框沒被蓋住');
  assert.ok(await noSideScroll(page));
  await page.setViewportSize({ width: 900, height: 900 });
  await until(async () => Math.abs(await width() - 290) <= 2, '900：290px');
  assert.ok(await inputUncovered(), '900：輸入框沒被蓋住');
  assert.ok(await noSideScroll(page));
  await page.setViewportSize({ width: 860, height: 900 });
  await page.waitForTimeout(400);
  if (!await records.isVisible()) await button(page, '打開課程紀錄').click();
  await until(async () => Math.abs(await width() - 290) <= 2, '860：290px');
  assert.ok(await noSideScroll(page));
}));

test('設計 T65 首頁與上課頁：背景、文字是規定的顏色；中英文手寫字都是芫荽體', () => withHome({}, async (home) => {
  const id = await home.start('Redis 季風');
  await home.whenStatus(id, 'ready');
  const look = (page, sel) => page.evaluate(async (q) => {
    await document.fonts.ready;
    const css = getComputedStyle(document.body);
    const font = getComputedStyle(document.querySelector(q)).fontFamily.split(',')[0].replaceAll(/["']/g, '').trim();
    const root = getComputedStyle(document.documentElement);
    return {
      bg: css.backgroundColor,
      ink: css.color,
      font,
      ready: document.fonts.check(`30px ${font}`, 'Redis') && document.fonts.check(`30px ${font}`, '季風'),
      vars: ['--paper', '--paper-deep', '--line', '--ink', '--blue', '--red', '--green', '--hl-yellow'].map((v) =>
        root.getPropertyValue(v).trim(),
      ),
    };
  }, sel);
  const want = {
    bg: 'rgb(251, 248, 240)',
    ink: 'rgb(42, 49, 64)',
    font: 'Iansui',
    ready: true,
    vars: ['#fbf8f0', '#f4eee0', '#e3dac6', '#2a3140', '#2563a8', '#b4472a', '#3b7d4f', '#f8cf5b'],
  };
  const page = await home.page();
  await page.getByRole('heading', { level: 1 }).waitFor();
  await page.evaluate(() => Promise.all([document.fonts.load('30px Iansui', 'Redis'), document.fonts.load('30px Iansui', '季風')]));
  assert.deepEqual(await look(page, 'h1'), want, '首頁');
  const board = await home.page(`/lessons/${id}`);
  await button(board, '繼續上課').click();
  await board.locator('.wb-choice').first().waitFor();
  await board.evaluate(() => Promise.all([document.fonts.load('30px Iansui', 'Redis'), document.fonts.load('30px Iansui', '季風')]));
  assert.deepEqual(await look(board, '[data-id="t1"]'), want, '上課頁');
  assert.deepEqual(
    await board.evaluate(() => ['.wb-viewport', '.wb-side'].map((q) => getComputedStyle(document.querySelector(q)).backgroundColor)),
    ['rgb(251, 248, 240)', 'rgb(244, 238, 224)'],
  );
}));
