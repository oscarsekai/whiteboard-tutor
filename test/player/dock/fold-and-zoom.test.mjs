// 收起底部面板、放大白板與面板的字、捲不到全空白、選「下課」直接下課、下載檔名。
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { endsClass } from '../../../shared/rules.ts';
import { shortTitle } from '../../../shared/title.ts';
import { choices, events, question, say, sleep, write } from '../../helpers.mjs';
import { closeBrowser, liveSession, rect } from '../../browser.mjs';

after(closeBrowser);

const board = (id = 'a', html = '<p>資料都放在記憶體，所以讀取很快</p>') => write(id, html, 'redis', 'Redis 架構');
const button = (page, name) => page.getByRole('button', { name, exact: true });
const folded = (page) => page.locator('.wb-dock').evaluate((el) => el.classList.contains('is-folded'));
const settled = async (page) => {
  await page.waitForSelector('.wb-choice');
  await sleep(1000);
};
async function lesson(options, fn) {
  const s = await liveSession(options);
  try {
    s.turn([say('先看白板'), board(), question('q', '<p>為什麼快？</p>', 'redis'), choices(['甲', '乙'], 'quiz')]);
    await settled(s.page);
    await fn(s, s.page);
    assert.deepEqual(s.errors, []);
  } finally {
    await s.close();
  }
}

test('收起面板：只剩一顆「回到題目」，按了題目還在；老師又開口時自己打開', () => lesson({ width: 800 }, async (s, page) => {
  const tall = (await rect(page, '.wb-dock')).height;
  await button(page, '收起').click();
  assert.equal(await page.locator('.wb-choice').first().isVisible(), false);
  assert.ok((await rect(page, '.wb-dock')).height < 60, `原本高 ${tall}`);
  await button(page, '回到題目').click();
  assert.equal(await page.locator('.wb-choice').count(), 2);
  assert.equal(await page.locator('.wb-choice').first().isVisible(), true);
  await button(page, '收起').click();
  s.turn([say('再看一個例子'), board('b'), question('q2', '<p>換一個呢？</p>', 'redis'), choices(['丙', '丁'], 'quiz')]);
  await page.getByText('丙').waitFor();
  assert.equal(await folded(page), false);
}));

test('按「＋」放大：行首留在畫面裡，面板的字跟著大；縮回來就恢復', () => lesson({ width: 1280 }, async (s, page) => {
  const left = async () => (await rect(page, '[data-id="a"]')).left - (await rect(page, '.wb-viewport')).left;
  const size = async () => (await rect(page, '.wb-choice')).height;
  const before = await size();
  for (let i = 0; i < 4; i++) await button(page, '放大').click();
  await sleep(300);
  assert.ok(await left() >= 0, `行首在畫面裡：${await left()}`);
  assert.ok(await size() > before * 1.2, `${before} → ${await size()}`);
  const dock = await rect(page, '.wb-dock');
  assert.ok(dock.top >= 0 && dock.bottom <= 900, JSON.stringify(dock));
  for (let i = 0; i < 6; i++) await button(page, '縮小').click();
  assert.ok(Math.abs(await size() - before) < 2, '縮小時面板的字不會比原本小');
}));

test('手機寬度放大：題目和選項再長，面板也不超出畫面，還收得起來', async () => {
  const s = await liveSession({ width: 390, height: 700 });
  try {
    const long = '這個選項寫得很長，長到在手機上會折成好幾行';
    s.turn([say('這一題的問句也很長，'.repeat(8)), board(), question('q', '<p>為什麼快？</p>', 'redis'),
      choices([`${long}一`, `${long}二`, `${long}三`], 'quiz')]);
    await settled(s.page);
    await button(s.page, '⋯').click();
    for (let i = 0; i < 4; i++) await button(s.page, '放大').click();
    await s.page.mouse.click(200, 90);
    await sleep(300);
    const dock = await rect(s.page, '.wb-dock');
    assert.ok(dock.top >= 50 && dock.bottom <= 700, JSON.stringify(dock));
    await s.page.locator('.wb-choice').last().scrollIntoViewIfNeeded();
    await button(s.page, '收起').click();
    assert.ok((await rect(s.page, '.wb-dock')).width < 200, '只剩那顆按鈕');
  } finally {
    await s.close();
  }
});

test('怎麼捲都還看得到內容', () => lesson({}, async (s, page) => {
  await page.mouse.move(700, 300);
  for (const [x, y] of [[0, 5000], [5000, 0], [0, -9000], [-9000, 0]]) {
    await page.mouse.wheel(x, y);
    await sleep(150);
    const seen = await page.evaluate(() => {
      const view = document.querySelector('.wb-viewport').getBoundingClientRect();
      const dock = document.querySelector('.wb-dock').getBoundingClientRect();
      return [...document.querySelectorAll('.wb-item')].map((el) => el.getBoundingClientRect())
        .some((b) => b.right > view.left + 20 && b.left < view.right - 20 && b.bottom > view.top + 20 && b.top < dock.top - 20);
    });
    assert.ok(seen, `捲 ${x},${y} 之後還看得到一塊`);
  }
}));

test('選方向時選了「下課」：直接下課，不當成一個回答交給老師', async () => {
  const s = await liveSession();
  try {
    s.turn([say('要繼續嗎'), board(), choices(['再看一個例子', '沒有問題了，下課'], 'next')]);
    await settled(s.page);
    await s.page.getByText('沒有問題了，下課').click();
    await sleep(500);
    const names = events(s.dir).map((e) => e.name);
    assert.ok(names.includes('lesson_ended'), names.join());
    assert.ok(!names.includes('learner_said'), names.join());
  } finally {
    await s.close();
  }
});

test('哪些選項算下課：真的課裡出現過的說法都算，下課前還要做別的不算', () => {
  for (const o of ['下課', '沒有問題了，準備下課', '我沒有問題了，幫我做總結', 'A. 下課，整理重點', '沒問題了，幫我整理重點收尾', '下課，再見', '沒問題了，到這裡就好',
    '今天就到這裡，謝謝老師']) assert.equal(endsClass(o, 'zh-Hant'), true, o);
  for (const o of ['下課前再考我一題', '先不要下課', '還想再聽一個例子', '總結一下剛剛的重點，再繼續', '雷雨快要結束了']) assert.equal(endsClass(o, 'zh-Hant'), false, o);
  for (const o of ['End class', 'I feel ready to finish the lesson', 'Wrap up the lesson']) assert.equal(endsClass(o, 'en'), true, o);
  for (const o of ['One more example before we end the class', 'Don’t end the lesson yet',
    'Why does the reaction stop?']) assert.equal(endsClass(o, 'en'), false, o);
});

test('下載檔名只留標題第一句，太長就截短', () => {
  assert.equal(shortTitle('肥皂泡為什麼有顏色'), '肥皂泡為什麼有顏色');
  assert.equal(shortTitle('期中考考光合作用，我上次只考 40 分，很緊張'), '期中考考光合作用');
  assert.equal(shortTitle('Node.js 24 event loop. I failed last time'), 'Node.js 24 event loop');
  assert.equal(shortTitle('？？'), '？？');
  assert.equal(Array.from(shortTitle('長'.repeat(80))).length, 25);
});
