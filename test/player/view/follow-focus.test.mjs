// 固定 100% 的鏡頭跟著焦點走、三欄版面與字級、「跟我來」。
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { choices, say, question, sleep } from '../../helpers.mjs';
import { liveSession, closeBrowser, boxes, inside } from '../../browser.mjs';

after(closeBrowser);

const w = (id, html, board = 'ds', title, place = 'body') => ({ do: 'note', id, board, place, html, ...(title ? { title } : {}) });
const diagram = (id, board = 'ds') => ({ do: 'show', id, as: 'sketch', caption: '三層金字塔', board,
  svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300">'
    + '<polygon points="200,20 380,280 20,280" fill="none" stroke="#2563A8" stroke-width="2.5"/>'
    + '<text x="200" y="200" font-size="22" text-anchor="middle">元件</text></svg>' });

/** 等鏡頭的 1 秒移動做完。 */
const settle = () => sleep(1150);

test('T54 半螢幕 720×900：縮放 100%、板書字級 30px、最後寫的板書完整落在可視區內', async () => {
  const s = await liveSession({ width: 720, height: 900, query: '?cps=1000&wcps=1000' });
  try {
    s.turn([
      w('title', '<h1>設計系統</h1>', 'ds', '設計系統'),
      w('a', '<p>核心價值：單一事實來源</p><ul><li>設計規範</li><li>元件庫</li></ul>'),
      w('b', '<p>隨堂小測驗：品牌主色換成綠色，Token 要怎麼改？</p>'),
      choices(['只改 Token 的值', '每個按鈕各改一次', '重做一套元件庫']),
    ]);
    await s.page.waitForSelector('.wb-choice');
    await settle(s.page);
    assert.equal(await s.page.locator('.wb-zoom-pct').innerText(), '100%');
    assert.equal(await s.page.locator('.wb-item[data-id="a"]').evaluate((el) => getComputedStyle(el).fontSize), '30px');
    const b = await boxes(s.page, 'b');
    assert.ok(inside(b), `最後寫的板書要在可視區內：${JSON.stringify(b)}`);
    // 題目固定是板書加圖的寬度，比這時的白板區寬：從每一行的開頭看起，上下完整
    s.turn([question('q', '<p>主色要在哪裡改？</p>', 'ds'), choices(['Token', '每個按鈕'], 'quiz')]);
    await s.page.waitForFunction(() => document.querySelector('.wb-choice-text')?.textContent === 'Token');
    await settle(s.page);
    const { el, view } = await boxes(s.page, 'q');
    assert.ok(el.left >= view.left && el.left <= view.left + 40 && el.top >= view.top && el.bottom <= view.bottom,
      JSON.stringify({ el, view }));
  } finally {
    await s.close();
  }
});

test('T55 1440×900：三欄由左到右是 main、visual、notes，每一條出現時都完整落在可視區內', async () => {
  const s = await liveSession({ width: 1440, height: 900, query: '?cps=1&wcps=1000' });
  try {
    const seen = {};
    const watch = async (id) => {
      await s.page.waitForSelector(`.wb-item[data-id="${id}"]`);
      await settle(s.page);
      seen[id] = await boxes(s.page, id);
    };
    s.turn([
      say('看左邊'),
      w('title', '<h1>設計系統</h1><p>單一事實來源</p>', 'ds', '設計系統'),
      say('看右邊'),
      diagram('pyramid'),
      say('看重點'),
      w('path', '<h3>今日重點</h3><ol><li>什麼是設計系統</li><li>三層結構</li><li>誰來維護</li></ol>', 'ds', undefined, 'recap'),
      choices(),
    ]);
    for (const id of ['title', 'pyramid', 'path']) await watch(id);
    for (const id of ['title', 'pyramid', 'path']) assert.ok(inside(seen[id]), `${id} 出現時要在可視區內：${JSON.stringify(seen[id])}`);
    const lefts = await s.page.evaluate(() =>
      ['title', 'pyramid', 'path'].map((id) => document.querySelector(`.wb-item[data-id="${id}"]`).getBoundingClientRect().left));
    assert.ok(lefts[0] < lefts[1] && lefts[1] < lefts[2], `欄的順序：${lefts}`);
    const cols = await s.page.evaluate(() =>
      [...document.querySelector('.wb-space').querySelectorAll('.wb-col')].map((c) => [c.className, c.offsetWidth]));
    assert.deepEqual(cols.map(([c, wd]) => [c.match(/wb-(main|visual|notes)/)[1], Math.round(wd)]),
      [['main', 480], ['visual', 480], ['notes', 360]]);
  } finally {
    await s.close();
  }
});

test('T55 視窗比白板窄時，左右超出的元素出現時鏡頭平移把它所在的欄置中', async () => {
  // 講稿和書寫並行：每條元素前面放一段講稿，下一段講稿要等前一段停留完，元素才一條條隔開出現
  const s = await liveSession({ width: 850, height: 900, query: '?cps=1&wcps=1000' });
  try {
    s.turn([say('看左邊'), w('title', '<h1>設計系統</h1>', 'ds', '設計系統'), say('看右邊'), diagram('pyramid'), say('看重點'),
      w('path', '<h3>今日重點</h3>', 'ds', undefined, 'recap'), choices()]);
    for (const id of ['title', 'pyramid', 'path']) {
      await s.page.waitForSelector(`.wb-item[data-id="${id}"]`);
      await settle(s.page);
      const b = await boxes(s.page, id);
      assert.ok(inside(b), `${id}：${JSON.stringify(b)}`);
      const colCenter = await s.page.locator(`.wb-item[data-id="${id}"]`)
        .evaluate((el) => { const r = el.closest('.wb-col').getBoundingClientRect(); return (r.left + r.right) / 2; });
      assert.ok(Math.abs(colCenter - 545) <= 20, `${id} 所在的欄置中：${colCenter}`);
    }
  } finally {
    await s.close();
  }
});

test('T56 拖到看不到焦點才出現「跟我來」；點了焦點回來、按鈕消失、之後照常跟隨；只拖一點點不出現', async () => {
  const s = await liveSession({ width: 1200, height: 900, query: '?cps=3&wcps=1000' });
  try {
    const follow = s.page.getByRole('button', { name: '跟我來' });
    s.turn([say('這段講稿會停比較久讓我們拖曳畫面'), w('a', '<p>第一段</p>', 'ds', '設計系統'), say('再停一下'), w('b', '<p>第二段</p>'), choices()]);
    await s.page.waitForSelector('.wb-item[data-id="a"]');
    await settle(s.page);
    assert.equal(await follow.isVisible(), false, '跟隨中不顯示');
    // 只拖一點點：焦點仍在可視區
    await s.page.mouse.move(600, 500);
    await s.page.mouse.down();
    await s.page.mouse.move(640, 520, { steps: 4 });
    await s.page.mouse.up();
    assert.equal(await follow.isVisible(), false, '焦點還看得到時不顯示');
    // 拖遠：焦點整個離開視窗（F6：還看得到一部分時不出現）
    await s.page.mouse.move(1150, 500);
    await s.page.mouse.down();
    await s.page.mouse.move(150, 500, { steps: 8 });
    await s.page.mouse.up();
    await follow.waitFor({ state: 'visible', timeout: 1000 });
    const box = await follow.boundingBox();
    assert.ok(box.x < 440 && box.y > 700, `在左下角：${JSON.stringify(box)}`);
    await follow.click();
    await settle(s.page);
    assert.equal(await follow.isVisible(), false, '點了之後消失');
    const focus = await s.page.evaluate(() => [...document.querySelectorAll('.wb-item')].at(-1).dataset.id);
    assert.ok(inside(await boxes(s.page, focus)), '焦點回到可視區');
    // 接下來的指令照常跟隨：再拖開一點（焦點仍可見），下一條板書出現時鏡頭不停在拖過的位置也會讓它露出
    await s.page.waitForSelector('.wb-item[data-id="b"]', { timeout: 8000 });
    await settle(s.page);
    assert.ok(inside(await boxes(s.page, 'b')), '之後的板書照常跟隨');
  } finally {
    await s.close();
  }
});
