// 實機驗收抓到的問題（F1–F4）：鏡頭避開頂部控制列與底部面板、折行的圈選、下課後不再重連。
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { choices, question, say, sleep, write } from '../../helpers.mjs';
import { liveSession, closeBrowser } from '../../browser.mjs';
import { linkedFonts } from '../../../server/page/fonts.ts';
import { rangeCovers } from '../../../shared/font-range.ts';

after(closeBrowser);


test('F1 鏡頭對齊白板頂端時，標題列完整露在頂部控制列下方', async () => {
  const s = await liveSession({ width: 1440, height: 900 });
  try {
    s.turn([write('a', '<p>開場</p>', 'redis_arch', 'Redis 效能管線'), choices()]);
    await s.page.waitForSelector('[data-id="a"]');
    await sleep(1200);
    const r = await s.page.evaluate(() => {
      const title = document.querySelector('.wb-space-title').getBoundingClientRect();
      const bars = ['.wb-top-left', '.wb-top-right'].map((sel) => document.querySelector(sel).getBoundingClientRect().bottom);
      return { titleTop: title.top, barsBottom: Math.max(...bars) };
    });
    assert.ok(r.titleTop >= r.barsBottom, `標題列頂端 ${r.titleTop} 要在控制列下緣 ${r.barsBottom} 之下`);
    assert.ok(r.titleTop - r.barsBottom <= 40, '也不要留太多空白');
  } finally {
    await s.close();
  }
});

test('F2 面板展開選項變高後，最後一段板書與螢光筆不被面板蓋住', async () => {
  const s = await liveSession({ width: 1440, height: 900 });
  try {
    const paras = Array.from({ length: 7 },
      (_, i) => write(`p${i}`, `<p>第 ${i + 1} 段：把整個 Redis 想像成一家超夯的美食街快炒攤，客人排隊點餐</p>`, 'redis_arch', i === 0 ? 'Redis 架構' : undefined));
    s.turn([
      ...paras,
      write('last', '<ul><li>唯一的快炒主廚：只替已經點好菜的單子以極限速度出餐。</li></ul>'),
      { do: 'mark', with: 'marker', on: 'last', color: 'green', words: '只替已經點好菜的單子以極限速度出餐' },
      question('q', '<p>你會怎麼選？</p>', 'redis_arch'),
      choices(['寫成 Lua 塞進 Redis 跑，因為在記憶體裡一定最快', '拉回多核心應用伺服器算，避免 Lua 霸佔 Redis 單一主執行緒', '開啟 Redis 6+ I/O Threads 就能平行跑完這個 Lua'], 'quiz'),
    ]);
    await s.page.waitForSelector('.wb-choice');
    await sleep(1300);
    const r = await s.page.evaluate(() => ({
      last: document.querySelector('[data-id="last"]').getBoundingClientRect().bottom,
      hl: Math.max(...[...document.querySelectorAll('[data-id="last"] .wb-hl')].map((e) => e.getBoundingClientRect().bottom)),
      dockTop: document.querySelector('.wb-dock').getBoundingClientRect().top,
    }));
    assert.ok(r.last <= r.dockTop && r.hl <= r.dockTop, `板書下緣 ${r.last}、螢光筆下緣 ${r.hl} 要在面板上緣 ${r.dockTop} 之上`);
  } finally {
    await s.close();
  }
});

test('F2 照驗收的順序（大段板書、右欄的圖、螢光筆、圈上面那行、再展開 3 排選項）：板書底部與螢光筆仍要露出', async () => {
  const s = await liveSession({ width: 1440, height: 900 });
  try {
    s.turn([write('a', '<p>開場</p>', 'redis_arch', 'Redis 效能管線'), choices()]);
    await s.page.waitForSelector('.wb-choice');
    const note = '<h2>換個講法：美食街的快炒主廚</h2><p>把整個 Redis 想像成一家超夯的美食街快炒攤：</p><ul>'
      + '<li>排隊點餐與找錢（網路 I/O）：客人想菜單、掏零錢超慢，主廚絕不親自站在前面乾等。</li>'
      + '<li>叫號機與點餐機（epoll）：同時接待 10,000 位客人，只有付款完成、菜單就緒才印單送進廚房。</li>'
      + '<li>唯一的快炒主廚（Redis 主執行緒）：食材全在手邊（RAM），只替已經點好菜的單子以極限速度出餐。</li></ul>';
    s.turn([
      write('note', note, 'food_court', '美食街叫號機比喻'),
      { do: 'show', id: 'svg', as: 'sketch', caption: '圖 3：美食街比喻對應表',
        svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 680 380">'
          + '<rect x="10" y="10" width="660" height="360" fill="#EFF8FF"/></svg>', board: 'food_court' },
      { do: 'mark', with: 'marker', on: 'note', color: 'green', words: '只替已經點好菜的單子以極限速度出餐' },
      { do: 'mark', with: 'ring', on: 'note', color: 'red', words: '絕不親自站在前面乾等' },
      say('最後換個情境考你！如果要對 Redis 裡一筆 50MB 的 JSON 用 Lua Script 做複雜 Regex 全文搜尋，你會怎麼選？'),
      question('q', '<p>你會怎麼選？</p>', 'food_court'),
      choices(['寫成 Lua 塞進 Redis 跑，因為在記憶體裡一定最快', '拉回多核心應用伺服器算，避免 Lua 霸佔 Redis 單一主執行緒', '開啟 Redis 6+ I/O Threads 就能平行跑完這個 Lua'], 'quiz'),
    ]);
    await s.page.waitForFunction(() => document.querySelectorAll('.wb-choice').length === 3);
    await sleep(1300);
    const r = await s.page.evaluate(() => ({
      note: document.querySelector('[data-id="note"]').getBoundingClientRect().bottom,
      hl: Math.max(...[...document.querySelectorAll('[data-id="note"] .wb-hl')].map((e) => e.getBoundingClientRect().bottom)),
      dockTop: document.querySelector('.wb-dock').getBoundingClientRect().top,
    }));
    assert.ok(r.note <= r.dockTop && r.hl <= r.dockTop, `板書下緣 ${r.note}、螢光筆下緣 ${r.hl} 要在面板上緣 ${r.dockTop} 之上`);
  } finally {
    await s.close();
  }
});

const LONG = '一二三四五六七八九十甲乙丙丁戊己庚辛壬癸子丑寅卯辰巳午未申酉';
const CIRCLED = '甲乙丙丁戊己庚辛壬癸';
const circledTurn = (title = 'R') =>
  [write('c', `<p>${LONG}</p>`, 'redis_arch', title), { do: 'mark', with: 'ring', on: 'c', color: 'red', words: CIRCLED }, choices()];
/** 橢圓圈到哪些字：strays 是圈到旁邊的，missed 是該圈而沒圈到的。 */
function circled(page) {
  return page.locator('[data-id="c"]').evaluate((item) => {
    const base = item.getBoundingClientRect();
    const k = item.offsetWidth / base.width;
    // 逐字量位置：用 Range 取每個字的方框
    const chars = [];
    const walker = document.createTreeWalker(item.querySelector('.wb-board'), NodeFilter.SHOW_TEXT);
    for (let n; (n = walker.nextNode()); ) {
      for (let i = 0; i < n.data.length; i++) {
        const range = document.createRange();
        range.setStart(n, i);
        range.setEnd(n, i + 1);
        const rect = range.getBoundingClientRect();
        chars.push({ ch: n.data[i], inTarget: !!n.parentElement.closest('.wb-circ-target'),
          x: (rect.left + rect.width / 2 - base.left) * k, y: (rect.top + rect.height / 2 - base.top) * k, top: Math.round(rect.top) });
      }
    }
    const paths = [...item.querySelectorAll('.wb-ann path')];
    const targetLines = new Set(chars.filter((c) => c.inTarget).map((c) => c.top));
    const inside = (c) => paths.some((p) => p.isPointInFill(new DOMPoint(c.x, c.y)));
    return {
      paths: paths.length,
      lines: targetLines.size,
      firstLine: chars.filter((c) => c.top === chars[0].top).length,
      targetText: chars.filter((c) => c.inTarget).map((c) => c.ch).join(''),
      strays: chars.filter((c) => !c.inTarget && inside(c)).map((c) => c.ch).join(''),
      missed: chars.filter((c) => c.inTarget && !inside(c)).map((c) => c.ch).join(''),
    };
  });
}

test('F3 圈選的字被自動折行切開時，每個視覺行各一個橢圓，不圈到旁邊的字', async () => {
  const s = await liveSession();
  try {
    s.turn(circledTurn());
    await s.page.waitForSelector('[data-id="c"] .wb-ann path');
    await sleep(600);
    const r = await circled(s.page);
    assert.equal(r.targetText, CIRCLED);
    assert.ok(r.lines >= 2, `測試前提：目標字要被折成兩行以上（${r.lines}）`);
    assert.equal(r.paths, r.lines, '每個視覺行一個橢圓');
    assert.equal(r.strays, '', '橢圓沒有圈到旁邊的字');
    assert.equal(r.missed, '', '被標的字都在橢圓裡');
  } finally {
    await s.close();
  }
});

test('F3b 字型一個一個到、文字重新折行：還有字型沒到的時候，橢圓也已經跟著字', async () => {
  // 字型切成很多小檔：標題用的字在另一個檔裡，那一個一直不到
  const TITLE = '龜';
  const facesOf = (text) =>
    [...linkedFonts().matchAll(/@font-face\s*\{[^}]*Iansui[^}]*\}/g)].map(([face]) => face)
    .filter((face) => rangeCovers(/unicode-range:\s*([^;}]+)/i.exec(face)?.[1], text));
  const FONT_URL = /\/fonts\/[^)'"]+/;
  const filesOf = (text) => facesOf(text).map((face) => FONT_URL.exec(face)[0]);
  const WIDE = '?wide';
  const [never] = filesOf(TITLE);
  assert.ok(never && !filesOf(LONG).includes(never), '測試前提：兩段字在不同的檔');
  const s = await liveSession();
  let releaseHand;
  const hand = new Promise((r) => (releaseHand = r));
  try {
    // 板書的字型先扣住，等橢圓照替代字型畫好再放；標題的那個檔一直不到，就不會有「全部載入完」
    await s.page.route('**/fonts/**', async (route) => {
      if (route.request().url().endsWith(never)) return;
      if (!route.request().url().endsWith(WIDE)) await hand;
      await route.continue();
    });
    // 替代字型用同一套字放大，每台電腦換字型之後的折行位置才都會變
    const wide = facesOf(LONG)
      .map((face) => face.replace(/font-family:[^;]+;/, 'font-family:Wide;size-adjust:130%;').replace(FONT_URL, (url) => url + WIDE));
    await s.page.addStyleTag({ content: `${wide.join('')}:root{--hand:Iansui,Wide}` });
    await s.page.evaluate((text) => document.fonts.load('30px Wide', text), LONG);
    s.turn(circledTurn(TITLE));
    await s.page.waitForSelector('[data-id="c"] .wb-ann path');
    await s.page.waitForSelector('.wb-choice');
    const before = await circled(s.page);
    assert.deepEqual([before.strays, before.missed], ['', '']);
    releaseHand();
    await s.page.waitForFunction((text) => document.fonts.check('30px Iansui', text), LONG);
    const r = await circled(s.page);
    assert.notEqual(r.firstLine, before.firstLine, '測試前提：換字型之後折行的位置變了');
    assert.equal(await s.page.evaluate(() => document.fonts.status), 'loading', '測試前提：還有字型沒到');
    assert.deepEqual([r.paths, r.strays, r.missed], [r.lines, '', '']);
  } finally {
    releaseHand();
    await s.page.unrouteAll({ behavior: 'ignoreErrors' });
    await s.close();
  }
});

test('F4 下課、收尾回合到了之後 stop：白板頁不再重連 /stream', async () => {
  const s = await liveSession({ query: '?cps=200' });
  try {
    s.turn([write('a', '<p>開場</p>', 'redis_arch', 'R'), say('開場'), choices()]);
    await s.page.waitForSelector('.wb-choice');
    s.h.run(['end', s.dir]);
    s.turn([say('收尾')], { final: true });
    await s.page.waitForFunction(() => document.querySelector('.wb-status').textContent === '已下課');
    s.h.run(['stop', s.dir]);
    await sleep(500);
    const streams = [];
    s.page.on('request', (req) => {
      if (new URL(req.url()).pathname === '/stream') streams.push(req.url());
    });
    await sleep(2500);
    assert.equal(streams.length, 0, `stop 之後又連了 ${streams.length} 次 /stream`);
    assert.equal(await s.page.locator('.wb-status').textContent(), '已下課');
  } finally {
    await s.close();
  }
});
