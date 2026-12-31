// 同一列的圖與板書、寬螢幕的鏡頭、選項不重複字母、notes 不搶鏡頭、下課後沒有暫停。
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { choices, say, question, sleep, events } from '../../helpers.mjs';
import { liveSession, closeBrowser, browser } from '../../browser.mjs';

after(closeBrowser);

const w = (id, html, place = 'body', title) => ({ do: 'note', id, board: 'sd', place, html, ...(title ? { title } : {}) });
const diagram = (id, h = 300) => ({ do: 'show', id, as: 'sketch', caption: '流量估算', board: 'sd',
  svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 ${h}">`
    + `<rect x="40" y="40" width="320" height="${h - 80}" fill="none" stroke="#2563A8" stroke-width="2.5"/>`
    + `<text x="200" y="${h / 2}" font-size="22" text-anchor="middle">短網址服務</text></svg>` });
const lines = (n, word) => Array.from({ length: n }, (_, i) => `<p>${word} 第 ${i + 1} 行</p>`).join('');
const rect = (page, id) =>
  page.evaluate((key) => document.querySelector(`.wb-item[data-id="${key}"]`).getBoundingClientRect().toJSON(), id);
/** 排版位置：畫面位置扣掉長回合「圖跟著停」的位移，量的是列對齊本身。 */
const layoutRect = (page, id) => page.evaluate((key) => {
  const el = document.querySelector(`.wb-item[data-id="${key}"]`);
  const r = el.getBoundingClientRect().toJSON();
  const k = r.width / (el.offsetWidth || 1);
  const dy = (parseFloat(getComputedStyle(el).translate.split(' ')[1]) || 0) * k;
  return { ...r, top: r.top - dy, bottom: r.bottom - dy, shift: dy };
}, id);
const camera = (page) => page.evaluate(() => document.querySelector('.wb-world').style.transform);
/** 可視區：左右是白板區，上下是頂部控制列與底部面板之間。 */
const view = (page) => page.evaluate(() => ({
  top: Math.max(...['.wb-top-left', '.wb-top-right'].map((s) => document.querySelector(s).getBoundingClientRect().bottom)),
  bottom: document.querySelector('.wb-dock').getBoundingClientRect().top,
  left: document.querySelector('.wb-viewport').getBoundingClientRect().left,
  right: innerWidth,
}));
const inside = (r, v) => r.left >= v.left - 1 && r.right <= v.right + 1 && r.top >= v.top - 1 && r.bottom <= v.bottom + 1;
/** 等鏡頭的 1 秒移動做完。 */
const settle = () => sleep(1150);
/** 等一回合播完（選項出現）。 */
const turnDone = (page, n) => page.waitForFunction((k) => document.querySelectorAll('.wb-choice').length === k, n, { timeout: 8000 });

test('T75 版面列對齊（1440×900）：每回合的圖跟該回合板書頂端對齊，第 2 回合整列在第 1 回合板書底部以下', async () => {
  const s = await liveSession({ width: 1440, height: 900, noRough: true });
  try {
    s.turn([w('t1', lines(11, '需求'), 'body', '短網址系統設計'), diagram('d1'), choices(['繼續', '再講一次'])]);
    await turnDone(s.page, 2);
    s.turn([w('t2', lines(3, '估算')), diagram('d2', 250), choices(['繼續', '再講一次'])]);
    await s.page.waitForSelector('.wb-item[data-id="d2"]');
    await turnDone(s.page, 2);
    await settle();
    const [t1, d1, t2, d2] = await Promise.all(['t1', 'd1', 't2', 'd2'].map((id) => layoutRect(s.page, id)));
    // 跟著停的位移只往下、圖的底部不超出自己那列板書的底部
    assert.ok(d1.shift >= 0 && d1.bottom + d1.shift <= t1.bottom + 1, `第 1 回合的圖只在自己那列裡移動：${JSON.stringify({ d1, t1 })}`);
    assert.ok(t1.height > 560 && t1.height < 660, `第 1 回合板書約 600px 高：${t1.height}`);
    assert.ok(Math.abs(d1.top - t1.top) <= 2, `第 1 回合的圖頂端跟板書頂端對齊：${d1.top} vs ${t1.top}`);
    assert.ok(Math.abs(d2.top - t2.top) <= 2, `第 2 回合的圖頂端跟板書頂端相差 2px 以內：${d2.top} vs ${t2.top}`);
    assert.ok(t2.top >= t1.bottom && d2.top >= t1.bottom, `第 2 回合整列在第 1 回合板書底部以下：${t2.top}、${d2.top} vs ${t1.bottom}`);
  } finally {
    await s.close();
  }
});

test('T75 同一回合後面的板書接在 main 下面、圖接在 visual 下面；notes 固定在白板頂端；改寫在原位', async () => {
  const s = await liveSession({ width: 1440, height: 900, noRough: true });
  try {
    s.turn([w('t1', lines(2, '需求'), 'body', '短網址系統設計'), w('path', '<h3>今日重點</h3>', 'recap'), choices(['繼續', '再講一次'])]);
    await turnDone(s.page, 2);
    s.turn([w('t2', lines(2, '估算')), w('t3', lines(2, '考題')), diagram('d2'), w('path', '<h3>今日重點 ✓</h3>', 'recap'),
      w('t1', lines(4, '需求改寫')), choices(['繼續', '再講一次'])]);
    await s.page.waitForFunction(() => document.querySelector('.wb-item[data-id="t1"]').textContent.includes('需求改寫 第 4 行'));
    await turnDone(s.page, 2);
    await settle();
    const [t1, t2, t3, d2, notes] = await Promise.all(['t1', 't2', 't3', 'd2', 'path'].map((id) => rect(s.page, id)));
    const title = await s.page.locator('.wb-space-title').evaluate((el) => el.getBoundingClientRect().bottom);
    assert.ok(t2.top >= t1.bottom, '改寫的 t1 在原位、長高後第 2 回合往下推');
    assert.ok(Math.abs(d2.top - t2.top) <= 2, `第 2 回合的圖跟該回合第一塊板書對齊：${d2.top} vs ${t2.top}`);
    assert.ok(t3.top > t2.bottom, '同一回合後面的板書接在下面');
    assert.ok(notes.top - title < 40, `notes 固定在白板頂端：${notes.top} vs 標題底 ${title}`);
  } finally {
    await s.close();
  }
});

test('T76 鏡頭（1440×900）：第 2 回合的圖播完時，同一列的板書和圖都完整在視窗內', async () => {
  const s = await liveSession({ width: 1440, height: 900, query: '?cps=1000&wcps=200', noRough: true });
  try {
    s.turn([w('t1', lines(11, '需求'), 'body', '短網址系統設計'), diagram('d1'), choices(['繼續', '再講一次'])]);
    await turnDone(s.page, 2);
    s.turn([say('來估算流量'), w('t2', lines(3, '估算')), diagram('d2', 250), choices(['繼續', '再講一次'])]);
    await s.page.waitForSelector('.wb-item[data-id="d2"]');
    // 圖播完後選項跟著出現、面板變高，鏡頭再往上推一次：等這些都做完再量
    await s.page.waitForFunction(() =>
      document.querySelector('.wb-choice-text')?.textContent === '繼續' && document.querySelectorAll('.wb-item[data-id="d2"]').length);
    await settle();
    const v = await view(s.page);
    for (const id of ['t2', 'd2']) {
      const r = await rect(s.page, id);
      assert.ok(inside(r, v), `${id} 完整在視窗內：${JSON.stringify(r)} / ${JSON.stringify(v)}`);
    }
    const t2 = await rect(s.page, 't2');
    const d2 = await rect(s.page, 'd2');
    const center = (v.left + v.right) / 2;
    assert.ok(Math.abs((t2.left + t2.left + 1008) / 2 - center) <= 2, `板書和圖整組置中：${t2.left} / ${d2.left}`);
  } finally {
    await s.close();
  }
});

test('T77 選項開頭是同一個字母加分隔符號時拿掉；送出的 text 是原本完整的選項', async () => {
  const s = await liveSession();
  try {
    s.turn([question('q', '<p>考題：短碼要幾碼？</p>', 'sd', '短網址'), choices(['A. 4 碼', 'B、5 碼', '(C) 7 碼'], 'quiz')]);
    await turnDone(s.page, 3);
    assert.deepEqual(await s.page.locator('.wb-choice-text').allInnerTexts(), ['4 碼', '5 碼', '7 碼']);
    assert.deepEqual(await s.page.locator('.wb-choice-letter').allInnerTexts(), ['A', 'B', 'C']);
    assert.deepEqual(await s.page.locator('.wb-choice').allInnerTexts().then((t) => t.map((x) => x.replace(/\s+/g, ' ').trim())),
      ['A 4 碼', 'B 5 碼', 'C 7 碼'], '每個只有一個字母');
    await s.page.locator('.wb-choice').first().click();
    let ev;
    for (let i = 0; i < 100 && !ev; i++, await sleep(30)) ev = events(s.dir).find((e) => e.type === 'choice');
    assert.equal(ev.text, 'A. 4 碼');
    s.turn([say('再一題'), question('q2', '<p>哪一種水果？</p>', 'sd'), choices(['Apple', 'A. 香蕉'], 'quiz')]);
    await s.page.waitForFunction(() => document.querySelector('.wb-choice-text')?.textContent === 'Apple');
    assert.deepEqual(await s.page.locator('.wb-choice-text').allInnerTexts(), ['Apple', 'A. 香蕉']);
  } finally {
    await s.close();
  }
});

test('T78 第 3 回合改寫已存在的 notes 不動鏡頭；第一次寫 notes 照常跟隨', async () => {
  // 720 寬時 notes 欄在視窗外：第一次寫 notes 時鏡頭要跟過去才看得到
  const s = await liveSession({ width: 720, height: 900, query: '?cps=1000&wcps=1000', noRough: true });
  try {
    s.turn([w('t1', lines(2, '需求'), 'body', '短網址系統設計'), w('path', '<h3>今日重點</h3><ol><li>需求</li><li>估算</li></ol>', 'recap'),
      choices(['繼續', '再講一次'])]);
    await turnDone(s.page, 2);
    await settle();
    assert.ok(inside(await rect(s.page, 'path'), await view(s.page)), '第一次寫 notes：鏡頭跟過去，notes 在可視區內');
    s.turn([w('t2', lines(12, '估算')), w('t3', lines(6, '考題')), choices(['繼續', '再講一次'])]);
    await s.page.waitForFunction(() => document.querySelector('.wb-item[data-id="t3"]'));
    await turnDone(s.page, 2);
    await settle();
    const below = await camera(s.page);
    s.turn([w('path', '<h3>今日重點</h3><ol><li>需求 ✓</li><li>估算 ✓</li></ol>', 'recap'), say('打勾'), choices(['繼續', '再講一次'])]);
    await s.page.waitForFunction(() => document.querySelector('.wb-item[data-id="path"]').textContent.includes('估算 ✓'));
    await turnDone(s.page, 2);
    await settle();
    assert.equal(await camera(s.page), below, '第 3 回合改寫 notes：鏡頭不動');
    assert.equal(await s.page.locator('.wb-follow').isVisible(), false, '焦點還是最後那塊板書，沒有「跟我來」');
  } finally {
    await s.close();
  }
});

test('T79 暫停中按「結束課程」：暫停鈕藏起來後播放不會卡住，收尾回合照常播完', async () => {
  const s = await liveSession({ query: '?cps=1000&wcps=1000' });
  try {
    s.turn([w('t1', '<p>開場</p>', 'body', '短網址'), say('開場'), choices(['繼續', '再講一次'])]);
    await turnDone(s.page, 2);
    await s.page.getByRole('button', { name: '暫停' }).click();
    await s.page.getByRole('button', { name: '結束課程' }).click();
    for (let i = 0; i < 100 && !events(s.dir).some((e) => e.name === 'lesson_ended'); i++) await sleep(30);
    s.turn([say('收尾：重點整理'), w('sum', '<p>重點整理</p>')], { final: true });
    await s.page.waitForFunction(() => document.querySelector('.wb-status').textContent === '已下課', null, { timeout: 8000 });
    assert.equal(await s.page.locator('.wb-item[data-id="sum"]').count(), 1);
  } finally {
    await s.close();
  }
});

test('T79 下課後沒有暫停：即時白板頁收到 lesson_ended、收尾回合播完後看不到；複習包播到結尾也一樣', async () => {
  const s = await liveSession({ query: '?cps=1000&wcps=1000' });
  try {
    s.turn([w('t1', '<p>開場</p>', 'body', '短網址'), say('開場'), choices(['繼續', '再講一次'])]);
    await turnDone(s.page, 2);
    assert.equal(await s.page.locator('.wb-pause').isVisible(), true, '上課中看得到暫停');
    await s.page.getByRole('button', { name: '結束課程' }).click();
    for (let i = 0; i < 100 && !events(s.dir).some((e) => e.name === 'lesson_ended'); i++) await sleep(30);
    s.turn([say('收尾：重點整理'), w('sum', '<p>重點整理</p>')], { final: true });
    await s.page.waitForFunction(() => document.querySelector('.wb-status').textContent === '已下課', null, { timeout: 8000 });
    assert.equal(await s.page.locator('.wb-pause').isVisible(), false, '下課後看不到暫停');
    const r = s.h.run(['export', s.dir]);
    assert.equal(r.status, 0, r.stderr);
    const context = await (await browser()).newContext({ locale: 'zh-TW', viewport: { width: 1440, height: 900 } });
    try {
      const page = await context.newPage();
      await page.goto(pathToFileURL(r.stdout.trim()).href + '?cps=1000&wcps=1000');
      await page.waitForSelector('.wb-pause');
      assert.equal(await page.locator('.wb-pause').isVisible(), true, '複習包播放中看得到暫停');
      await page.waitForFunction(() => document.querySelector('.wb-item[data-id="sum"]'), null, { timeout: 8000 });
      await page.waitForFunction(() => getComputedStyle(document.querySelector('.wb-pause')).display === 'none', null, { timeout: 8000 });
    } finally {
      await context.close();
    }
  } finally {
    await s.close();
  }
});
