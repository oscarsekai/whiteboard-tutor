// 每回合開頭把這回合那一列框到畫面上方、縮放回 100%；觸控板兩指滑動是捲動，捏合（ctrl＋滾輪）才縮放。
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { choices, sleep } from '../../helpers.mjs';
import { liveSession, closeBrowser } from '../../browser.mjs';

after(closeBrowser);

const w = (id, html, board = 'ddia', title) => ({ do: 'note', id, board, place: 'body', html, ...(title ? { title } : {}) });
const diagram = (id) => ({ do: 'show', id, as: 'sketch', caption: '兩種做法', board: 'ddia',
  svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300">'
    + '<rect x="20" y="20" width="360" height="260" fill="none" stroke="#2563A8" stroke-width="3"/>'
    + '<text x="200" y="160" font-size="24" text-anchor="middle">讀 vs 寫</text></svg>' });
const long = (n) => `<p>${Array.from({ length: n }, (_, i) => `第 ${i + 1} 行說明文字，讓這回合的板書夠長。`).join('<br>')}</p>`;
const settle = () => sleep(1200);
const pct = (page) => page.locator('.wb-zoom-pct').innerText();
/** 元素頂端在可視區（頂部控制列到底部面板之間）裡的相對位置：0 是上緣、1 是下緣。 */
const relTop = (page, id) => page.evaluate((key) => {
  const r = document.querySelector(`.wb-item[data-id="${key}"]`).getBoundingClientRect();
  const top = Math.max(...['.wb-top-left', '.wb-top-right'].map((s) => document.querySelector(s).getBoundingClientRect().bottom));
  const bottom = document.querySelector('.wb-dock').getBoundingClientRect().top;
  return (r.top - top) / (bottom - top);
}, id);
const spaceTop = (page) => page.locator('.wb-space[data-board="ddia"]').evaluate((el) => el.getBoundingClientRect().top);

test('T85 兩指滑動捲動畫面不縮放；ctrl＋滾輪才縮放；下一回合縮放回 100%，這回合第一塊板書的頂端在可視區上方', async () => {
  const s = await liveSession({ width: 1300, height: 900 });
  try {
    s.turn([w('a', long(4), 'ddia', 'DDIA'), choices()]);
    await s.page.waitForSelector('.wb-item[data-id="a"]');
    await settle();
    await s.page.mouse.move(650, 400);
    const y0 = await spaceTop(s.page);
    await s.page.mouse.wheel(0, 200);
    await sleep(100);
    assert.equal(await pct(s.page), '100%', '兩指滑動不縮放');
    assert.ok(Math.abs((y0 - await spaceTop(s.page)) - 200) <= 2, '兩指往下滑，白板往上捲 200px');
    await s.page.keyboard.down('Control');
    await s.page.mouse.wheel(0, 300);
    await s.page.keyboard.up('Control');
    assert.notEqual(await pct(s.page), '100%', 'ctrl＋滾輪（觸控板捏合）縮放');

    s.turn([w('b', long(3)), diagram('d'), choices()]);
    await s.page.waitForSelector('.wb-item[data-id="d"]');
    await settle();
    assert.equal(await pct(s.page), '100%', '新回合縮放回 100%');
    const rb = await relTop(s.page, 'b');
    assert.ok(rb >= 0 && rb <= 0.3, `這回合第一塊板書的頂端在可視區上方三成內：${rb}`);
  } finally {
    await s.close();
  }
});

test('T86 前一回合很短、下一回合的板書原本就在畫面裡：鏡頭照樣把它移到可視區上方；重新整理後也一樣', async () => {
  const s = await liveSession({ width: 1300, height: 900 });
  try {
    s.turn([w('a', long(2), 'ddia', 'DDIA'), choices()]);
    await s.page.waitForSelector('.wb-item[data-id="a"]');
    s.turn([w('b', long(2)), choices()]);
    await s.page.waitForSelector('.wb-item[data-id="b"]');
    // 同一回合後面再寫一塊：白板標題不會被拉回來、把這回合的列推下去
    s.turn([w('c', long(2)), w('c2', '<p>補一句</p>'), choices()]);
    await s.page.waitForSelector('.wb-item[data-id="c2"]');
    await settle();
    const live = await relTop(s.page, 'c');
    assert.ok(live >= 0 && live <= 0.3, `即時播放：${live}`);
    await s.page.reload();
    await s.page.waitForSelector('.wb-item[data-id="c"]');
    await settle();
    const restored = await relTop(s.page, 'c');
    assert.ok(restored >= 0 && restored <= 0.3, `重新整理後：${restored}`);
    assert.equal(await pct(s.page), '100%');
  } finally {
    await s.close();
  }
});

/** 元素在畫面上的上下緣，和可視區上下緣（頂部控制列下緣、底部面板上緣）。 */
const vbox = (page, id) => page.evaluate((key) => {
  const r = document.querySelector(`.wb-item[data-id="${key}"]`).getBoundingClientRect();
  const top = Math.max(...['.wb-top-left', '.wb-top-right'].map((s) => document.querySelector(s).getBoundingClientRect().bottom));
  return { top: r.top, bottom: r.bottom, viewTop: top, viewBottom: document.querySelector('.wb-dock').getBoundingClientRect().top };
}, id);

test('T87 長回合（1440×900）：板書捲到題目時，這回合的圖停在可視區上方、整張看得到；下一回合的圖不被它蓋到', async () => {
  const s = await liveSession({ width: 1440, height: 900 });
  try {
    s.turn([w('a', long(14), 'ddia', 'DDIA'), diagram('d'), w('q', '<h3>小測驗</h3><p>A. 甲<br>B. 乙<br>C. 丙</p>'), choices()]);
    await s.page.waitForSelector('.wb-choices button');
    await settle();
    const d = await vbox(s.page, 'd');
    assert.ok(d.top >= d.viewTop - 1 && d.bottom <= d.viewBottom + 1, `長回合的圖整張在可視區：${JSON.stringify(d)}`);
    const q = await vbox(s.page, 'q');
    assert.ok(q.bottom <= q.viewBottom + 1, '題目也看得到');

    s.turn([w('b', '<p>下一回合</p>'), { ...diagram('e') }, choices()]);
    await s.page.waitForSelector('.wb-item[data-id="e"]');
    await settle();
    const d2 = await vbox(s.page, 'd');
    const e = await vbox(s.page, 'e');
    assert.ok(d2.bottom <= e.top, `上一回合的圖停在自己那列，不蓋到下一回合的圖：${JSON.stringify({ d2, e })}`);
  } finally {
    await s.close();
  }
});

test('T88 窄視窗（850 寬，板書和圖不並排）：圖不跟著停', async () => {
  const s = await liveSession({ width: 850, height: 900 });
  try {
    s.turn([w('a', long(14), 'ddia', 'DDIA'), diagram('d'), w('q', '<p>題目</p>'), choices()]);
    await s.page.waitForSelector('.wb-choices button');
    await settle();
    const t = await s.page.locator('.wb-item[data-id="d"]').evaluate((el) => getComputedStyle(el).translate);
    assert.ok(t === 'none' || /^0px( 0px)?$/.test(t), `沒有位移：${t}`);
  } finally {
    await s.close();
  }
});
