// 板書、標記與結構圖畫上去的樣子；繞過驗證的危險內容被清掉。
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { parseBoard } from '../../../shared/board/board.ts';
import { choices, write, say } from '../../helpers.mjs';
import { liveSession, closeBrowser, ownClock, written } from '../../browser.mjs';

after(closeBrowser);
const item = (id) => `.wb-item[data-id="${id}"]`;

test('T21 新白板標題、板書與手寫字體；繞過驗證的危險內容被清掉', async () => {
  const s = await liveSession();
  try {
    await s.page.evaluate(() => { window.alerted = false; window.alert = () => { window.alerted = true; }; });
    s.turn([{ do: 'note', id: 'intro', html: '<p>Redis 很快</p>', board: 'redis_arch', place: 'body', title: 'Redis 架構' }, choices()]);
    await written(s.page, item('intro'));
    assert.equal(await s.page.locator('.wb-space-title').innerText(), 'Redis 架構');
    assert.equal((await s.page.locator(item('intro')).innerText()).trim(), 'Redis 很快');
    const font = await s.page.locator(item('intro')).evaluate((el) => getComputedStyle(el).fontFamily);
    assert.match(font, /Iansui/);
    assert.doesNotMatch(font, /cursive/);
    const loaded = await s.page.evaluate(async () => {
      const faces = await Promise.all([document.fonts.load('26px Iansui', '很快'), document.fonts.load('26px Iansui', 'Redis')]);
      return faces.every((f) => f.length > 0);
    });
    assert.equal(loaded, true);
    s.writeRaw([{ do: 'note', id: 'evil',
      html: '<p onclick="window.alerted=true">點我<script>alert(1)</script><span style="color:#FF00FF;background:url(x)">紫</span>'
        + '<img src=x onerror="window.alerted=true"></p>', board: 'redis_arch', place: 'body' }]);
    await written(s.page, item('evil'));
    const html = await s.page.locator(item('evil')).innerHTML();
    const text = await s.page.locator(item('evil')).innerText();
    assert.doesNotMatch(text, /alert\(1\)/);
    assert.doesNotMatch(html, /onclick|onerror|<script|<img|style=/i);
    await s.page.locator(item('evil')).click();
    assert.equal(await s.page.evaluate(() => window.alerted), false);
    assert.deepEqual(s.errors, []);
  } finally {
    await s.close();
  }
});

test('T22 數學式用 KaTeX 排版；\\$ 是錢字號；code 裡照字面', async () => {
  const s = await liveSession();
  try {
    s.turn([{ do: 'note', id: 'm', html: '<p>解 $x^2 = 2x + 3$ 吧</p><p>只要 \\$5</p><p><code>$a$</code></p>', board: 'redis_arch',
      place: 'body', title: 'Redis 架構' }, choices()]);
    await written(s.page, item('m'));
    const lines = await s.page.locator(`${item('m')} p`).allInnerTexts();
    assert.match(lines[1], /^只要 \$5$/);
    assert.equal(lines[2], '$a$');
    await s.page.waitForSelector(`${item('m')} .wb-math .katex`, { timeout: 10000 });
    const first = await s.page.locator(`${item('m')} p`).first().innerText();
    assert.doesNotMatch(first.replace(/\n/g, ''), /\$/);
  } finally {
    await s.close();
  }
});

test('同一段寫了兩個金額：錢字號照字面，不當成數學式；旁邊真的數學式照樣排版', () => {
  const kinds = (html) =>
    parseBoard(html).root.children[0].children.flatMap((c) => c.pieces).map((p) => (p.kind === 'math' ? `[${p.tex}]` : p.s)).join('');
  for (const [html, seen] of [
    ['<p>every $1 you pay. You paid $12.</p>', 'every $1 you pay. You paid $12.'],
    ['<p>$5-$10，買$2送$3</p>', '$5-$10，買$2送$3'],
    ['<p>付 $2 and $x+1$ 元</p>', '付 $2 and [x+1] 元'],
    ['<p>$x$ 和 $y^2$，$5$ 個</p>', '[x] 和 [y^2]，[5] 個'],
  ]) assert.equal(kinds(html), seen);
});

test('T23 螢光筆只包住要標的字；碰到數學式整個標；跨段每段各一', async () => {
  const s = await liveSession();
  try {
    s.turn([
      { do: 'note', id: 'sun', html: '<p>任何時刻，50% 是向陽的白天，50% 是背陽的黑夜</p>', board: 'redis_arch', place: 'body', title: 'Redis 架構' },
      { do: 'mark', with: 'marker', on: 'sun', color: 'green', words: '50% 是向陽的白天' },
      { do: 'note', id: 'eq', html: '<p>所以 $x^2 = 4$ 有兩個解</p>', board: 'redis_arch', place: 'body', title: 'Redis 架構' },
      { do: 'mark', with: 'marker', on: 'eq', color: 'yellow', words: '所以 $x' },
      { do: 'note', id: 'two', html: '<p>第一行</p><p>第二行</p>', board: 'redis_arch', place: 'body', title: 'Redis 架構' },
      { do: 'mark', with: 'marker', on: 'two', color: 'yellow', words: '第一行\n第二行' },
      choices(),
    ]);
    await s.page.waitForSelector(`${item('two')} .wb-hl`);
    const sun = await s.page.locator(`${item('sun')} .wb-hl`).allInnerTexts();
    assert.equal(sun.join(''), '50% 是向陽的白天');
    assert.equal(await s.page.locator(`${item('sun')} .wb-hl-green`).count(), sun.length);
    const eqMath = await s.page.locator(`${item('eq')} .wb-hl .wb-math`).count();
    assert.equal(eqMath, 1);
    const marks = await s.page.locator(`${item('two')} .wb-hl`)
      .evaluateAll((els) =>
      els.map((e) => [e.closest('p') && [...e.closest('.wb-board').querySelectorAll('p')].indexOf(e.closest('p')), e.textContent]));
    assert.deepEqual(marks, [[0, '第一行'], [1, '第二行']]);
  } finally {
    await s.close();
  }
});

test('T24 手繪圈的橢圓包住被標的字', async () => {
  const s = await liveSession();
  try {
    s.turn([
      { do: 'note', id: 'c', html: '<p>Redis 是 <b>單執行緒</b> 的事件迴圈</p>', board: 'redis_arch', place: 'body', title: 'Redis 架構' },
      { do: 'mark', with: 'ring', on: 'c', color: 'blue', words: '單執行緒 的事件' },
      choices(),
    ]);
    await s.page.waitForSelector(`${item('c')} .wb-ann path`);
    await s.page.waitForTimeout(500);
    const { box, text } = await s.page.locator(item('c')).evaluate((el) => {
      const r = el.querySelector('.wb-ann path').getBoundingClientRect();
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const t of el.querySelectorAll('.wb-circ-target')) for (const q of t.getClientRects()) {
        x0 = Math.min(x0, q.left); y0 = Math.min(y0, q.top); x1 = Math.max(x1, q.right); y1 = Math.max(y1, q.bottom);
      }
      return { box: { r: [r.left, r.top, r.right, r.bottom], t: [x0, y0, x1, y1] },
        text: [...el.querySelectorAll('.wb-circ-target')].map((t) => t.textContent).join('') };
    });
    assert.equal(text.replace(/\s+/g, ' ').trim(), '單執行緒 的事件');
    const [rl, rt, rr, rb] = box.r;
    const [tl, tt, tr, tb] = box.t;
    assert.ok(rl <= tl && rt <= tt && rr >= tr && rb >= tb, JSON.stringify(box));
    const stroke = await s.page.locator(`${item('c')} .wb-ann path`).getAttribute('stroke');
    assert.equal(stroke, '#2563A8');
  } finally {
    await s.close();
  }
});
const DIAGRAM = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 680 380">
<rect id="frame" x="4" y="4" width="672" height="372" fill="none" stroke="#2A3140"/>
<g data-layer="layer1" id="l1"><rect x="20" y="20" width="100" height="60" fill="#EFF8FF"/></g>
<g data-layer="layer2" id="l2"><rect x="200" y="20" width="100" height="60"/><g data-layer="inner" id="l2in">
<circle cx="250" cy="150" r="20"/></g></g>
<g data-layer="layer3" id="l3"><rect x="400" y="20" width="100" height="60"/></g>
</svg>`;

test('T25 結構圖圖層依序出現、內層跟外層一起；caption；繞過驗證的 script 與 onload 被清掉', async () => {
  // 原圖的圖層（手繪化載入失敗時顯示的就是它）；手繪化後的圖層順序在 T57 測
  const s = await liveSession({ query: '?cps=1000', noRough: true });
  try {
    const clock = await ownClock(s.page);
    s.turn([
      { do: 'note', id: 'w', html: '<p>架構</p>', board: 'redis_arch', place: 'body', title: 'Redis 架構' },
      { do: 'show', id: 'd', as: 'sketch', svg: DIAGRAM, caption: 'Redis 管線', board: 'redis_arch' },
      choices(),
    ]);
    await clock.until((sel) => document.querySelector(sel), `${item('d')} svg`, '圖出現');
    // 每走 20ms 取樣各層透明度，記下第一次超過 0.5 的時間。時間由測試推進：電腦卡住時，真正的 20ms 裡可能已經畫完兩層
    const firsts = {};
    for (let t = 0; t < 2500 && Object.keys(firsts).length < 5; t += 20) {
      const visible = await s.page.evaluate(() => {
        const ids = { frame: 'svg', l1: '#l1', l2: '#l2', l2in: '#l2in', l3: '#l3' };
        const root = document.querySelector('.wb-item[data-id="d"]');
        const opacity = (el) => {
          let o = 1;
          for (let n = el; n && n !== root; n = n.parentElement) o *= Number(getComputedStyle(n).opacity);
          return o;
        };
        return Object.keys(ids).filter((k) => root.querySelector(ids[k]) && opacity(root.querySelector(ids[k])) > 0.5);
      });
      for (const k of visible) firsts[k] ??= t;
      await clock.advance(20);
    }
    await clock.resume();
    assert.ok(firsts.frame < firsts.l1 && firsts.l1 < firsts.l2 && firsts.l2 < firsts.l3, JSON.stringify(firsts));
    assert.ok(Math.abs(firsts.l2in - firsts.l2) < 60, JSON.stringify(firsts));
    assert.equal(await s.page.locator(`${item('d')} figcaption`).innerText(), 'Redis 管線');
    await s.page.evaluate(() => { window.hit = false; });
    s.writeRaw([{ do: 'show', id: 'evil', as: 'sketch',
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 680 380" onload="window.hit=true"><script>window.hit=true</script>'
        + '<rect onclick="window.hit=true" width="10" height="10"/><a href="javascript:window.hit=true"><text>x</text></a>'
        + '</svg>', board: 'redis_arch' }]);
    await s.page.waitForSelector(`${item('evil')} svg`);
    const html = await s.page.locator(item('evil')).innerHTML();
    assert.doesNotMatch(html, /<script|onload|onclick|javascript:/i);
    assert.equal(await s.page.evaluate(() => window.hit), false);
  } finally {
    await s.close();
  }
});

test('T39、T66 同一個 id：圖只留第二次；板書被取代時螢光筆消失', async () => {
  // 用原圖裡的 id 分辨第一次和第二次的內容：擋掉手繪化（手繪化會換掉圖裡的元素）
  const s = await liveSession({ noRough: true });
  try {
    s.turn([
      { do: 'note', id: 'w', html: '<p>舊的重點</p>', board: 'redis_arch', place: 'body', title: 'Redis 架構' },
      { do: 'mark', with: 'marker', on: 'w', color: 'yellow', words: '舊的重點' },
      { do: 'show', id: 'd', as: 'sketch',
        svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 680 380"><rect id="first" width="10" height="10"/></svg>',
        board: 'redis_arch' },
      choices(),
    ]);
    await s.page.waitForSelector(`${item('w')} .wb-hl`);
    s.turn([
      { do: 'note', id: 'w', html: '<p>新的重點</p>', board: 'redis_arch', place: 'body', title: 'Redis 架構' },
      { do: 'show', id: 'd', as: 'sketch',
        svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 680 380"><rect id="second" width="10" height="10"/></svg>',
        board: 'redis_arch' },
      say('換了'),
      choices(),
    ]);
    await s.page.waitForSelector('#second');
    assert.equal(await s.page.locator(item('d')).count(), 1);
    assert.equal(await s.page.locator('#first').count(), 0);
    assert.equal(await s.page.locator(item('w')).count(), 1);
    assert.equal((await s.page.locator(item('w')).innerText()).trim(), '新的重點');
    assert.equal(await s.page.locator(`${item('w')} .wb-hl`).count(), 0);
    // 原位取代：仍是左欄第一個元素
    assert.equal(await s.page.locator('.wb-main .wb-item').first().getAttribute('data-id'), 'w');
  } finally {
    await s.close();
  }
});

test('板書捲到上方控制列後面時被遮住，不跟課名和按鈕疊在一起', async () => {
  const s = await liveSession();
  try {
    const strip = () => s.page.screenshot({ clip: { x: 0, y: 0, width: s.page.viewportSize().width, height: 14 } });
    s.turn([write('long', Array.from({ length: 30 }, (_, i) => `<p>第 ${i} 行板書，寫得長一點才會橫過控制列</p>`).join(''), 'redis_arch', 'Redis 架構'),
      choices()]);
    await written(s.page, item('long'));
    await s.page.waitForTimeout(1200);
    const lineAt = (y) =>
      s.page.evaluate((at) =>
      [...document.querySelectorAll('[data-id="long"] p')].some((p) => { const r = p.getBoundingClientRect();
      return r.top < at && r.bottom > at + 8; }), y);
    const shots = [];
    for (let i = 0; i < 6; i++) {
      await s.page.mouse.move(700, 300);
      await s.page.mouse.wheel(0, i % 2 ? 23 : 31);
      await s.page.waitForTimeout(150);
      if (await lineAt(3)) shots.push(await strip());
    }
    assert.ok(shots.length >= 2, '板書有捲到控制列後面');
    assert.ok(shots.every((shot) => shot.equals(shots[0])), '控制列那一帶看不到板書');
  } finally {
    await s.close();
  }
});
