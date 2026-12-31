// 白板在畫布上兩塊一排、往下換排；滑過板書或圖就出現虛線框和「提問」選單。
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { choices, sleep } from '../../helpers.mjs';
import { liveSession, closeBrowser } from '../../browser.mjs';

after(closeBrowser);

const w = (id, html, board, title, place = 'body') => ({ do: 'note', id, board, place, html, ...(title ? { title } : {}) });
const diagram = (id, board) => ({ do: 'show', id, as: 'sketch', caption: '圖', board,
  svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300">'
    + '<rect x="20" y="20" width="360" height="260" fill="none" stroke="#2563A8" stroke-width="3"/></svg>' });
const lines = (n) => `<p>${Array.from({ length: n }, (_, i) => `第 ${i + 1} 行說明文字。`).join('<br>')}</p>`;
/** 白板在畫布（world）座標裡的位置：用畫面位置換算，不受鏡頭影響。 */
const worldRects = (page) => page.evaluate(() => {
  const world = document.querySelector('.wb-world').getBoundingClientRect();
  const s = Number(document.querySelector('.wb-zoom-pct').innerText.replace('%', '')) / 100;
  return Object.fromEntries([...document.querySelectorAll('.wb-space')].map((el) => {
    const r = el.getBoundingClientRect();
    return [el.dataset.board,
      { left: (r.left - world.left) / s, top: (r.top - world.top) / s, right: (r.right - world.left) / s,
      bottom: (r.bottom - world.top) / s, width: r.width / s }];
  }));
});

test('T89 白板兩塊一排、第三塊換到下一排；沒寫今日重點的白板不留那欄；鏡頭移到新白板時它在畫面裡', async () => {
  const s = await liveSession({ width: 1440, height: 900 });
  try {
    // 第一塊的板書比圖長：鏡頭在下一排時，這張圖也不能跟著捲動滑進下一排的白板
    s.turn([w('a', lines(12), 's1', '負載參數'), w('path', '<h3>今日重點</h3><ol><li>一</li></ol>', 's1', null, 'recap'), diagram('fig', 's1'),
      choices()]);
    await s.page.waitForSelector('.wb-item[data-id="path"]');
    s.turn([w('b', lines(8), 's2', '兩種做法'), choices()]);
    await s.page.waitForSelector('.wb-item[data-id="b"]');
    s.turn([w('c', lines(2), 's3', '名人帳號'), choices()]);
    await s.page.waitForSelector('.wb-item[data-id="c"]');
    s.turn([w('d', lines(2), 's4', '物化檢視'), choices()]);
    await s.page.waitForSelector('.wb-item[data-id="d"]');
    await sleep(1200);
    const r = await worldRects(s.page);
    assert.ok(Math.abs(r.s1.width - 1496) <= 1, `有今日重點的白板三欄寬：${r.s1.width}`);
    assert.ok(Math.abs(r.s2.width - 1088) <= 1, `沒有今日重點的白板只有板書與圖兩欄：${r.s2.width}`);
    assert.ok(Math.abs(r.s2.top - r.s1.top) <= 1 && r.s2.left >= r.s1.right, `第二塊在第一塊右邊：${JSON.stringify([r.s1, r.s2])}`);
    assert.ok(Math.abs(r.s3.left - r.s1.left) <= 1, '第三塊換到下一排、靠左');
    assert.ok(r.s3.top >= Math.max(r.s1.bottom, r.s2.bottom) + 100, `第三塊在上一排最高那塊的下面，留出排距：${JSON.stringify(r)}`);
    assert.ok(Math.abs(r.s4.top - r.s3.top) <= 1 && r.s4.left >= r.s3.right, '第四塊在第三塊右邊');
    const box = await s.page.locator('.wb-item[data-id="d"]').boundingBox();
    assert.ok(box.x >= 240 && box.x + box.width <= 1440 && box.y >= 0 && box.y + box.height <= 900, `鏡頭移到第四塊：${JSON.stringify(box)}`);
    assert.equal(await s.page.locator('.wb-zoom-pct').innerText(), '100%');
    const fig = await s.page.locator('.wb-item[data-id="fig"]').evaluate((el) => el.getBoundingClientRect().bottom);
    const s1 = await s.page.locator('.wb-space[data-board="s1"]').evaluate((el) => el.getBoundingClientRect().bottom);
    assert.ok(fig <= s1 + 1, `第一塊的圖留在第一塊裡：圖底 ${fig}，白板底 ${s1}`);

    // 上一排的白板長高：下一排整排往下推，不重疊
    s.turn([w('a2', lines(20), 's1'), choices()]);
    await s.page.waitForSelector('.wb-item[data-id="a2"]');
    await sleep(1200);
    const r2 = await worldRects(s.page);
    assert.ok(r2.s3.top >= r2.s1.bottom + 100 && r2.s4.top === r2.s3.top, `上一排長高後下一排往下推：${JSON.stringify(r2)}`);
  } finally {
    await s.close();
  }
});

test('T90 滑過板書或圖：那一塊出現虛線框，上方出現「提問｜解釋一下｜再簡單一點｜舉個例子」；移開就收起，點一下會釘住', async () => {
  const s = await liveSession({ width: 1440, height: 900 });
  try {
    s.turn([w('a', lines(3), 's1', '負載參數'), choices()]);
    await s.page.waitForSelector('.wb-choice');
    await sleep(1200);
    const item = s.page.locator('.wb-item[data-id="a"]');
    const box = await item.boundingBox();
    await s.page.mouse.move(box.x + 30, box.y + 30);
    await s.page.waitForSelector('.wb-bubble.is-open', { timeout: 1000 });
    assert.equal(await item.evaluate((el) => getComputedStyle(el).outlineStyle), 'dashed', '滑過去出現虛線框');
    assert.equal(await s.page.locator('.wb-bubble-label').innerText(), '提問');
    assert.deepEqual(await s.page.locator('.wb-bubble button').allInnerTexts(), ['解釋一下', '再簡單一點', '舉個例子']);
    const bub = await s.page.locator('.wb-bubble').boundingBox();
    assert.ok(bub.y + bub.height <= box.y - 8, `選單在那一塊的上方：${JSON.stringify({ bub, box })}`);
    assert.ok(Math.abs(bub.x - box.x) <= 12, `選單對齊那一塊的左緣：${bub.x} vs ${box.x}`);

    // 從那一塊移到選單上：選單不收
    await s.page.mouse.move(bub.x + bub.width / 2, bub.y + bub.height / 2, { steps: 4 });
    await sleep(300);
    assert.equal(await s.page.locator('.wb-bubble.is-open').count(), 1, '移到選單上不收');
    // 移到空白處：收起、虛線框消失
    await s.page.mouse.move(1300, 500, { steps: 4 });
    await sleep(400);
    assert.equal(await s.page.locator('.wb-bubble.is-open').count(), 0, '移開就收起');
    assert.equal(await item.evaluate((el) => getComputedStyle(el).outlineStyle), 'none');

    // 點一下：釘住，移開也不收；點空白處才收
    await s.page.mouse.click(box.x + 30, box.y + 30);
    await s.page.mouse.move(1300, 500, { steps: 4 });
    await sleep(400);
    assert.equal(await s.page.locator('.wb-bubble.is-open').count(), 1, '點了之後移開也不收');
    await s.page.mouse.click(1300, 500);
    await sleep(200);
    assert.equal(await s.page.locator('.wb-bubble.is-open').count(), 0, '點空白處收起');
  } finally {
    await s.close();
  }
});

const itemBox = (page, id) => page.locator(`.wb-item[data-id="${id}"]`).boundingBox();
const menuOpen = (page) => page.locator('.wb-bubble.is-open').count();
const visibleArea = (page) => page.evaluate(() => ({
  top: Math.max(...['.wb-top-left', '.wb-top-right'].map((s) => document.querySelector(s).getBoundingClientRect().bottom)),
  bottom: document.querySelector('.wb-dock').getBoundingClientRect().top,
}));

test('T91 滑鼠從區塊直接移到底部面板：選單和虛線框收起', async () => {
  const s = await liveSession({ width: 1440, height: 900 });
  try {
    s.turn([w('a', lines(3), 's1', '負載參數'), choices()]);
    await s.page.waitForSelector('.wb-choice');
    await sleep(1200);
    const box = await itemBox(s.page, 'a');
    await s.page.mouse.move(box.x + 30, box.y + 30);
    await s.page.waitForSelector('.wb-bubble.is-open', { timeout: 1000 });
    const dock = await s.page.locator('.wb-dock').boundingBox();
    await s.page.mouse.move(dock.x + dock.width / 2, dock.y + dock.height / 2);
    await sleep(600);
    assert.equal(await menuOpen(s.page), 0);
  } finally {
    await s.close();
  }
});

test('T92 滑鼠離開區塊後在空白處一直動：選單照樣在移開後很快收起', async () => {
  const s = await liveSession({ width: 1440, height: 900 });
  try {
    s.turn([w('a', lines(3), 's1', '負載參數'), choices()]);
    await s.page.waitForSelector('.wb-choice');
    await sleep(1200);
    const box = await itemBox(s.page, 'a');
    await s.page.mouse.move(box.x + 30, box.y + 30);
    await s.page.waitForSelector('.wb-bubble.is-open', { timeout: 1000 });
    for (let i = 0; i < 12; i++) {
      await s.page.mouse.move(1250 + (i % 2) * 20, 400);
      await sleep(60);
    }
    assert.equal(await menuOpen(s.page), 0);
  } finally {
    await s.close();
  }
});

test('T93 比畫面還高的區塊，上下緣都在畫面外：選單仍整個露在可視區裡', async () => {
  const s = await liveSession({ width: 1440, height: 900 });
  try {
    s.turn([w('a', lines(40), 's1', '長推導'), choices()]);
    await s.page.waitForSelector('.wb-choice');
    await sleep(1200);
    await s.page.mouse.move(1300, 300);
    await s.page.mouse.wheel(0, -700);
    await sleep(200);
    const box = await itemBox(s.page, 'a');
    const area = await visibleArea(s.page);
    assert.ok(box.y < area.top && box.y + box.height > area.bottom, `前提：上下緣都在畫面外 ${JSON.stringify({ box, area })}`);
    await s.page.mouse.move(box.x + 100, 250);
    await s.page.waitForSelector('.wb-bubble.is-open', { timeout: 1000 });
    const b = await s.page.locator('.wb-bubble').boundingBox();
    assert.ok(b.y >= area.top && b.y + b.height <= area.bottom, JSON.stringify({ b, area }));
  } finally {
    await s.close();
  }
});

test('T94 選單開著時鏡頭自己移到新白板：選單不會留在原處、指著別的內容', async () => {
  const s = await liveSession({ width: 1440, height: 900 });
  try {
    s.turn([w('a', lines(3), 's1', '負載參數'), choices()]);
    await s.page.waitForSelector('.wb-choice');
    await sleep(1200);
    const box = await itemBox(s.page, 'a');
    await s.page.mouse.click(box.x + 30, box.y + 30);
    await s.page.waitForSelector('.wb-bubble.is-open', { timeout: 1000 });
    s.turn([w('b', lines(3), 's2', '兩種做法'), choices()]);
    await s.page.waitForSelector('.wb-item[data-id="b"]');
    await sleep(1500);
    assert.equal(await menuOpen(s.page), 0);
  } finally {
    await s.close();
  }
});

test('T95 鏡頭在第二排時第一排的白板長高：正在看的內容從頭到尾不動', async () => {
  const s = await liveSession({ width: 1440, height: 900 });
  try {
    for (const [id, sp] of [['a', 's1'], ['b', 's2'], ['c', 's3']]) {
      s.turn([w(id, lines(3), sp, sp), choices()]);
      await s.page.waitForSelector(`.wb-item[data-id="${id}"]`);
    }
    await s.page.waitForSelector('.wb-choice');
    await sleep(1500);
    const tops = await s.page.evaluate(async () => {
      const c = document.querySelector('.wb-item[data-id="c"]');
      const out = [c.getBoundingClientRect().top];
      document.querySelector('.wb-item[data-id="a"]').style.paddingBottom = '400px';
      for (let i = 0; i < 30; i++) {
        // 畫面真正畫出來的位置：排在 ResizeObserver 之後量
        await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
        out.push(c.getBoundingClientRect().top);
      }
      return out;
    });
    assert.ok(tops.every((t) => Math.abs(t - tops[0]) <= 2), `位置變動：${tops.map(Math.round).join(',')}`);
  } finally {
    await s.close();
  }
});

test('T96 白板區比板書加圖寬：板書和圖整組放在白板區正中間', async () => {
  for (const width of [1440, 2000]) {
    const s = await liveSession({ width, height: 900 });
    try {
      s.turn([w('a', lines(3), 's1', '負載參數'), diagram('fig', 's1'), choices()]);
      await s.page.waitForSelector('.wb-choice');
      await sleep(1300);
      const a = await itemBox(s.page, 'a');
      const f = await itemBox(s.page, 'fig');
      const center = (a.x + f.x + f.width) / 2;
      assert.ok(Math.abs(center - (240 + width) / 2) <= 2, `${width}：中心 ${center}`);
    } finally {
      await s.close();
    }
  }
});

test('T97 送出後等老師：上一題的問句收起，顯示學習者剛選的答案和會動的等待提示；下一回合到了就消失', async () => {
  const s = await liveSession({ width: 1440, height: 900 });
  try {
    s.turn([w('a', lines(3), 's1', '負載參數'), { do: 'say', words: '哪一個比較好？' }, choices(['甲方案', '乙方案', '丙方案'])]);
    await s.page.waitForSelector('.wb-choice');
    await s.page.locator('.wb-choice').nth(1).click();
    await s.page.waitForSelector('.wb-dock.is-waiting', { timeout: 1000 });
    assert.equal(await s.page.locator('.wb-transcript').isVisible(), false, '上一題的問句收起');
    assert.match(await s.page.locator('.wb-echo').innerText(), /乙方案/);
    const st = await s.page.locator('.wb-status')
      .evaluate((el) => ({ size: parseFloat(getComputedStyle(el).fontSize), text: el.innerText,
      anim: getComputedStyle(el, '::after').animationName }));
    assert.equal(st.text, '老師正在準備…');
    assert.ok(st.size >= 15 && st.anim !== 'none', JSON.stringify(st));
    s.turn([{ do: 'say', words: '答對了' }, choices()]);
    await s.page.waitForSelector('.wb-choice');
    assert.equal(await s.page.locator('.wb-dock.is-waiting').count(), 0);
    assert.equal(await s.page.locator('.wb-echo').isVisible(), false);
    assert.equal(await s.page.locator('.wb-transcript').isVisible(), true);
  } finally {
    await s.close();
  }
});
