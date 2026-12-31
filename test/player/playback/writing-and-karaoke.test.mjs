// 結構圖手繪化、板書逐字寫出、邊講邊寫、講稿卡拉 OK、螢光筆與圈選的筆尖。
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { choices, say, sleep } from '../../helpers.mjs';
import { liveSession, closeBrowser, recordTimeline } from '../../browser.mjs';

after(closeBrowser);

const w = (id, html, board = 'ds', title) => ({ do: 'note', id, board, place: 'body', html, ...(title ? { title } : {}) });
const within = (actual, expected, label) =>
  assert.ok(Math.abs(actual - expected) <= expected * 0.2, `${label}：${actual}ms，預期約 ${expected}ms`);

const PYRAMID = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300">
<line x1="360" y1="280" x2="360" y2="40" stroke="#2563A8" stroke-width="3"/>
<g data-layer="底層" id="g1"><polygon points="40,280 320,280 280,200 80,200" fill="#B4E8FE" stroke="#2563A8" stroke-width="2.5"/>
<text x="180" y="250" font-size="22" text-anchor="middle">設計代幣</text></g>
<g data-layer="中層" id="g2"><polygon points="80,200 280,200 240,120 120,120" fill="#B2EDED" stroke="#00BBBB" stroke-width="2.5"/>
<text x="180" y="170" font-size="22" text-anchor="middle">基礎元件</text></g>
<g data-layer="頂層" id="g3"><polygon points="120,120 240,120 180,30" fill="#D7D0F6" stroke="#7B61E1" stroke-width="2.5"/>
<text x="180" y="100" font-size="22" text-anchor="middle">複合模式</text></g>
</svg>`;
const pyramid = { do: 'show', id: 'pyr', as: 'sketch', caption: '三層金字塔', svg: PYRAMID, board: 'ds' };

/** 每 20ms 取樣各層的透明度，記下第一次超過 0.5 的時間。 */
const layerTimes = (page) => page.evaluate(async () => {
  const root = document.querySelector('.wb-item[data-id="pyr"]');
  const opacity = (el) => {
    let o = 1;
    for (let n = el; n && n !== root; n = n.parentElement) o *= Number(getComputedStyle(n).opacity);
    return o * (getComputedStyle(root).visibility === 'hidden' ? 0 : 1);
  };
  const t0 = performance.now();
  const seen = {};
  while (performance.now() - t0 < 5000 && Object.keys(seen).length < 4) {
    const svg = root.querySelector('svg');
    const parts = { base: svg, ...Object.fromEntries(['g1', 'g2', 'g3'].map((id) => [id, svg?.querySelector(`#${id}`)])) };
    for (const [k, el] of Object.entries(parts)) if (!(k in seen) && el && opacity(el) > 0.5) seen[k] = performance.now() - t0;
    await new Promise((r) => setTimeout(r, 20));
  }
  return seen;
});

test('T57 結構圖手繪化：顯示的 SVG 跟原圖不同、群組照順序淡入；沒有手繪函式庫時顯示原圖、沒有錯誤', async () => {
  const drawn = await liveSession({ query: '?cps=1000&wcps=1000' });
  try {
    drawn.turn([w('a', '<p>三層</p>', 'ds', '設計系統'), pyramid, choices()]);
    await drawn.page.waitForSelector('.wb-item[data-id="pyr"] svg');
    const times = await layerTimes(drawn.page);
    assert.ok(times.base <= times.g1 && times.g1 < times.g2 && times.g2 < times.g3, JSON.stringify(times));
    await drawn.page.waitForSelector('.wb-choice', { timeout: 8000 }); // 畫完，筆收起來
    const shown = await drawn.page.locator('.wb-item[data-id="pyr"] svg').evaluate((svg) => ({
      polygons: svg.querySelectorAll('polygon').length,
      paths: svg.querySelectorAll('path').length,
      groups: [...svg.querySelectorAll('g[data-layer]')].map((g) => g.getAttribute('data-layer')),
      width: svg.getBoundingClientRect().width,
    }));
    assert.equal(shown.polygons, 0, '多邊形被換成手繪路徑');
    assert.ok(shown.paths > 3);
    assert.deepEqual(shown.groups, ['底層', '中層', '頂層']);
    assert.ok(Math.abs(shown.width - 400) <= 1, `照 viewBox 寬度顯示：${shown.width}`);
    assert.deepEqual(drawn.errors, []);
  } finally {
    await drawn.close();
  }

  const s = await liveSession({ query: '?cps=1000&wcps=1000', noRough: true });
  try {
    s.turn([w('a', '<p>三層</p>', 'ds', '設計系統'), pyramid, choices()]);
    await s.page.waitForSelector('.wb-choice', { timeout: 8000 });
    const shown = await s.page.locator('.wb-item[data-id="pyr"] svg')
      .evaluate((svg) => ({ polygons: svg.querySelectorAll('polygon').length,
      visible: getComputedStyle(svg.closest('.wb-item')).visibility }));
    assert.equal(shown.polygons, 3, '顯示原圖');
    assert.equal(shown.visible, 'visible');
    assert.deepEqual(s.errors, []);
  } finally {
    await s.close();
  }
});

/** 板書裡看得到的字數（不算空白）。 */
const visibleChars = (page, id) => page.locator(`.wb-item[data-id="${id}"] .wb-board`).evaluate((board) => {
  let n = 0;
  const walker = document.createTreeWalker(board, NodeFilter.SHOW_TEXT);
  for (let t; (t = walker.nextNode()); ) if (getComputedStyle(
    t.parentElement).visibility !== 'hidden') n += Array.from(t.data.replace(/\s/g, '')).length;
  return n;
});
const penVisible = (page) =>
  page.evaluate(() =>
  [...document.querySelectorAll('.wb-pen')].some((p) =>
  p.getBoundingClientRect().width > 0 && getComputedStyle(p).visibility !== 'hidden'));

test('T58 板書逐字寫出：?wcps=20 的 40 字約 2 秒寫完；寫到一半看得到部分的字和白板筆；寫完筆消失；數學式整段一起出現', async () => {
  const s = await liveSession({ query: '?cps=1000&wcps=20' });
  try {
    const text = '設計系統是軟體產品的樂高積木與組裝手冊讓工程師和設計師不用每次都從頭造輪子好棒耶';
    assert.equal(Array.from(text).length, 40);
    s.turn([w('a', `<p>${text}</p>`, 'ds', '設計系統'), choices()]);
    await s.page.waitForSelector('.wb-item[data-id="a"]');
    const t0 = Date.now();
    await sleep(900);
    const mid = await visibleChars(s.page, 'a');
    assert.ok(mid > 0 && mid < 40, `寫到一半看得到 ${mid} 字`);
    assert.equal(await penVisible(s.page), true, '寫的時候看得到白板筆');
    await s.page.waitForFunction(() =>
      document.querySelectorAll('.wb-item[data-id="a"] .wb-unrev').length === 0 && !document.querySelector('.wb-pen'), null,
      { timeout: 5000, polling: 20 });
    within(Date.now() - t0, 2000, '40 字');
    assert.equal(await visibleChars(s.page, 'a'), 40);
    assert.equal(await penVisible(s.page), false, '寫完筆消失');

    // 數學式：取樣過程中，數學式要嘛整段看不到、要嘛整段看得到
    s.turn([w('m', '<p>面積公式是 $x^2$ 喔</p>'), choices()]);
    await s.page.waitForSelector('.wb-item[data-id="m"]');
    const states = await s.page.evaluate(async () => {
      const out = new Set();
      for (let i = 0; i < 60; i++) {
        const m = document.querySelector('.wb-item[data-id="m"] .wb-math');
        const all = m ? [m, ...m.querySelectorAll('*')] : [];
        out.add(all.map((e) => getComputedStyle(e).visibility).filter((v, j, a) => a.indexOf(v) === j).join('+'));
        await new Promise((r) => setTimeout(r, 15));
      }
      return [...out];
    });
    assert.ok(states.every((st) => st === 'hidden' || st === 'visible'), `數學式沒有寫到一半的狀態：${states}`);
  } finally {
    await s.close();
  }
});

test('T59 邊講邊寫：say 後的板書 0.3 秒內開始寫；下一段 say 等講稿停留和書寫都結束', async () => {
  const s = await liveSession({ query: '?cps=30&wcps=20' });
  try {
    const at = await recordTimeline(s.page);
    const s1 = '一'.repeat(30);
    const s2 = '第二段講稿';
    s.turn([say(s1), w('a', `<p>${'寫'.repeat(20)}</p>`, 'ds', '設計系統'), say(s2), choices()]);
    const t1 = await at('say', s1);
    const ta = await at('item', 'a');
    assert.ok(ta - t1 <= 300, `板書在講稿出現後 ${ta - t1}ms 開始寫`);
    const t2 = await at('say', s2);
    // 講稿停留 30 字÷30＝1 秒，但最少 1.2 秒；書寫 20 字÷20＝1 秒：取較長的 1.2 秒
    within(t2 - t1, 1200, '第二段講稿');
  } finally {
    await s.close();
  }
});

test('T59 書寫比講稿長時，下一段講稿等書寫寫完', async () => {
  const s = await liveSession({ query: '?cps=1000&wcps=20' });
  try {
    const at = await recordTimeline(s.page);
    s.turn([say('短'), w('a', `<p>${'寫'.repeat(40)}</p>`, 'ds', '設計系統'), say('下一段'), choices()]);
    const t1 = await at('say', '短');
    within(await at('say', '下一段') - t1, 2000, '等 40 字寫完');
  } finally {
    await s.close();
  }
});

test('T60 講稿卡拉 OK：播到一半已唸和未唸的字樣式不同；播完全部是已唸的樣式', async () => {
  const s = await liveSession({ query: '?cps=10' });
  try {
    const text = '設計系統就像樂高積木組與組裝手冊讓大家不用從頭造輪子';
    s.turn([w('a', '<p>開場</p>', 'ds', '設計系統'), say(text), choices()]);
    await s.page.waitForFunction((t) => document.querySelector('.wb-transcript').textContent === t, text);
    await sleep(1000);
    const styleOf = () => s.page.locator('.wb-transcript').evaluate((tr) => {
      const walker = document.createTreeWalker(tr, NodeFilter.SHOW_TEXT);
      const styles = [];
      for (let t; (t = walker.nextNode()); ) {
        const st = getComputedStyle(t.parentElement);
        for (const c of Array.from(t.data)) styles.push({ c, s: `${st.fontWeight}|${st.color}` });
      }
      return styles;
    });
    const mid = await styleOf();
    const kinds = [...new Set(mid.map((x) => x.s))];
    assert.equal(kinds.length, 2, `播到一半有兩種樣式：${kinds}`);
    // 已唸的在前、未唸的在後
    const firstUnread = mid.findIndex((x) => x.s !== mid[0].s);
    assert.ok(firstUnread > 0 && mid.slice(firstUnread).every((x) => x.s === mid[firstUnread].s), '唸到哪亮到哪');
    const read = mid[0].s;
    await s.page.waitForSelector('.wb-choice', { timeout: 6000 });
    const end = await styleOf();
    assert.ok(end.every((x) => x.s === read), '播完全部是已唸的樣式');
  } finally {
    await s.close();
  }
});

test('T61 螢光筆與圈選播放中看得到筆尖，播完消失', async () => {
  const s = await liveSession({ query: '?cps=1000&wcps=1000' });
  try {
    await s.page.evaluate(() => {
      window.__pen = { hl: false, circ: false };
      new MutationObserver(() => {
        const pen = document.querySelector('.wb-pen');
        if (!pen) return;
        if (document.querySelector('.wb-hl') && !document.querySelector('.wb-ann path')) window.__pen.hl = true;
        if (document.querySelector('.wb-ann path')) window.__pen.circ = true;
      }).observe(document.body, { childList: true, subtree: true });
    });
    s.turn([
      w('a', '<p>核心價值是單一事實來源</p>', 'ds', '設計系統'),
      { do: 'mark', with: 'marker', on: 'a', color: 'green', words: '核心價值' },
      { do: 'mark', with: 'ring', on: 'a', color: 'blue', words: '單一事實來源' },
      choices(),
    ]);
    await s.page.waitForSelector('.wb-choice');
    await sleep(300);
    assert.deepEqual(await s.page.evaluate(() => window.__pen), { hl: true, circ: true });
    assert.equal(await s.page.locator('.wb-pen').count(), 0, '播完筆消失');
  } finally {
    await s.close();
  }
});
