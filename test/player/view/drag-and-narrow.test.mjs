// F5–F10：拖曳不選字、跟我來、白板標題、窄視窗工具列、清單圓點、收起選項。
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { choices, makeHome, newLesson, question, say, sendTurn, sleep, until } from '../../helpers.mjs';
import { boxes, browser, closeBrowser, inside, liveSession, still, written } from '../../browser.mjs';

after(closeBrowser);

const w = (id, html, board = 'ds', title, place = 'body') => ({ do: 'note', id, board, place, html, ...(title ? { title } : {}) });

/** 用滑鼠從 (x, y) 拖 (dx, dy)。 */
async function drag(page, x, y, dx, dy) {
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 10 });
  await page.mouse.up();
}

test('T65 在白板上拖曳平移不會選到任何文字（起點在空白處或板書上都一樣）；點板書仍跳出解釋選單', async () => {
  const s = await liveSession({ width: 1200, height: 900 });
  try {
    s.turn([w('a', '<p>設計系統是單一事實來源</p><p>元件庫、設計規範、Token</p>', 'ds', '設計系統'), choices()]);
    await written(s.page, '.wb-item[data-id="a"]');
    await s.page.waitForSelector('.wb-choice');
    await sleep(1100);
    // 空白處：visual 欄下方沒有板書；往右拖，板書才留在視窗內給下一步當起點
    await drag(s.page, 900, 600, 250, 0);
    assert.equal(await s.page.evaluate(() => window.getSelection().toString()), '', '從空白處拖曳不選字');
    // 起點落在板書文字上
    const r = await s.page.locator('.wb-item[data-id="a"]').boundingBox();
    await drag(s.page, r.x + 10, r.y + 20, 300, 0);
    assert.equal(await s.page.evaluate(() => window.getSelection().toString()), '', '從板書上拖曳不選字');
    // 點板書某段仍會跳出解釋選單
    const r2 = await s.page.locator('.wb-item[data-id="a"]').boundingBox();
    await s.page.mouse.click(r2.x + 20, r2.y + 20);
    await s.page.waitForSelector('.wb-bubble.is-open', { timeout: 1000 });
    assert.equal(await s.page.getByRole('button', { name: '解釋一下' }).isVisible(), true);
  } finally {
    await s.close();
  }
});

test('T66 焦點還有一部分在視窗內時不出現「跟我來」；拖到底、只剩一截才出現；點了焦點回來、按鈕消失', async () => {
  const s = await liveSession({ width: 1200, height: 900, query: '?cps=2' });
  try {
    const follow = s.page.getByRole('button', { name: '跟我來' });
    s.turn([say('這段講稿會停比較久，讓我們拖曳畫面看看'), w('a', '<p>第一段板書</p><p>第二行</p>', 'ds', '設計系統'), choices()]);
    await written(s.page, '.wb-item[data-id="a"]');
    await sleep(1150);
    // 往上拖 120px：板書頂端被頂部控制列蓋住，但還看得到一部分
    await drag(s.page, 600, 500, 0, -120);
    const partly = await boxes(s.page, 'a');
    assert.ok(!inside(partly) && partly.el.bottom > 0, `拖過之後一部分在可視區外、仍有一部分在視窗內：${JSON.stringify(partly)}`);
    await sleep(100);
    assert.equal(await follow.isVisible(), false, '還看得到一部分時不出現');
    // 往左拖到底：捲不到全空白，留一截
    await drag(s.page, 1150, 500, -1000, 0);
    const gone = await boxes(s.page, 'a');
    assert.ok(gone.el.right > gone.view.left && gone.el.right < gone.view.left + 80, `只剩一截：${JSON.stringify(gone)}`);
    await follow.waitFor({ state: 'visible', timeout: 1000 });
    await follow.click();
    await sleep(1150);
    assert.equal(await follow.isVisible(), false, '點了之後消失');
    assert.ok(inside(await boxes(s.page, 'a')), '焦點回到可視區');
  } finally {
    await s.close();
  }
});

test('T66 焦點往底部面板後面拖：不會整塊被蓋住，出現「跟我來」', async () => {
  const s = await liveSession({ width: 1200, height: 900, query: '?cps=2' });
  try {
    const follow = s.page.getByRole('button', { name: '跟我來' });
    s.turn([say('這段講稿會停比較久，讓我們拖曳畫面看看'), w('a', '<p>一行</p>', 'ds', '設計系統'), choices()]);
    await written(s.page, '.wb-item[data-id="a"]');
    await s.page.waitForSelector('.wb-choice');
    await sleep(1150);
    const { el, dock } = await s.page.evaluate(() => ({
      el: document.querySelector('.wb-item[data-id="a"]').getBoundingClientRect().toJSON(),
      dock: document.querySelector('.wb-dock').getBoundingClientRect().toJSON(),
    }));
    assert.ok(el.right - el.left <= dock.right - dock.left - 40 && el.bottom - el.top < dock.bottom - dock.top - 20,
      `板書要比面板小才蓋得住：${JSON.stringify({ el, dock })}`);
    // 往右下拖，想把板書整塊拖到底部面板後面
    await drag(s.page, 600, 200, Math.round(dock.left + 20 - el.left), Math.round(dock.top + 10 - el.top));
    const after = await s.page.locator('.wb-item[data-id="a"]').evaluate((e) => e.getBoundingClientRect().toJSON());
    assert.ok(after.top < dock.top - 40, `面板上面還看得到一截：${JSON.stringify({ after, dock })}`);
    await follow.waitFor({ state: 'visible', timeout: 1000 });
  } finally {
    await s.close();
  }
});

const diagram = (id) => ({ do: 'show', id, as: 'sketch', caption: '三層金字塔', board: 'ds',
  svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300">'
    + '<polygon points="200,20 380,280 20,280" fill="none" stroke="#2563A8" stroke-width="2.5"/>'
    + '<text x="200" y="200" font-size="22" text-anchor="middle">元件</text></svg>' });
/** 白板標題上緣與頂部控制列下緣。 */
const titleGap = (page) => page.evaluate(() => {
  const bar = Math.max(...['.wb-top-left', '.wb-top-right'].map((s) => document.querySelector(s).getBoundingClientRect().bottom));
  return { title: document.querySelector('.wb-space-title').getBoundingClientRect().top, bar };
});

for (const [width, height] of [[1440, 900], [720, 900]]) {
  test(`T67 ${width}×${height}：第 1 回合寫 main、畫 visual，第 2 回合改寫 notes 的 path → 每一條播完時白板標題都在頂部控制列下面；考題放不下時才捲上去`, async () => {
    const s = await liveSession({ width, height, query: '?cps=10', noRough: true });
    try {
      const check = async (label) => {
        await still(s.page);
        const g = await titleGap(s.page);
        assert.ok(g.title >= g.bar, `${label}：標題上緣 ${g.title} 要在控制列下緣 ${g.bar} 之下`);
      };
      s.turn([
        say('今天來談設計系統的三層'),
        w('intro', '<h2>設計系統是什麼</h2><p>核心價值：單一事實來源</p><ul><li>設計規範與元件庫</li><li>讓跨團隊共用同一套</li></ul>', 'ds', '設計系統'),
        say('右邊這張圖是三層結構'),
        diagram('pyramid'),
        say('最右邊是今天的重點'),
        w('path', '<ol><li>什麼是設計系統</li><li>三層結構</li><li>誰來維護</li></ol>', 'ds', undefined, 'recap'),
      ], { part: true });
      await written(s.page, '.wb-item[data-id="intro"]', 8000);
      await check('main 板書');
      await s.page.waitForSelector('.wb-item[data-id="pyramid"] svg', { timeout: 8000 });
      await check('visual 圖');
      await written(s.page, '.wb-item[data-id="path"]', 8000);
      await check('notes 重點');
      // 考題一出來鏡頭就往下捲：量完重點才送，電腦再忙也不會量到捲動之後的
      s.turn([
        say('先考你一題，看看剛才講的三層你記得多少，再想想誰最需要它，不用急著回答'),
        question('check', '<h3>先看團隊最痛的問題：</h3><p>導入設計系統最主要想解決哪一件事？</p><p>A. 跨專案 UI 不一致<br>B. 後端資料庫太慢<br>C. 缺少自動部署</p>', 'ds'),
      ], { part: true });
      await written(s.page, '.wb-item[data-id="check"]', 8000);
      // 考題排在圖下面，要往下捲才放得進畫面，這時標題可以捲上去；捲得比需要的多就不對
      let q;
      await until(async () => { q = await boxes(s.page, 'check'); return q.el.top >= q.view.top && q.el.bottom <= q.view.bottom; },
        '考題上下完整', 3000);
      const g = await titleGap(s.page);
      assert.ok(g.title >= g.bar || q.el.bottom + g.bar - g.title > q.view.bottom - 16, `放得下標題時標題要露出：${JSON.stringify({ g, q })}`);
      // 選項出現時面板變高、要往下捲才看得到考題（F7 允許標題捲上去），所以量完考題才送選項
      s.turn([
        say('想一想再選，選完我們看下一步'),
        choices(['A. 跨專案 UI 不一致，重複造輪子難維護', 'B. 後端資料庫查詢太慢', 'C. 伺服器容器缺少自動部署'], 'quiz'),
      ]);
      await s.page.waitForSelector('.wb-choice', { timeout: 8000 });
      await still(s.page);
      const camera = () => s.page.evaluate(() => document.querySelector('.wb-world').style.transform);
      const before = await camera();
      s.turn([
        w('path', '<ol><li>什麼是設計系統 ✓</li><li>三層結構</li><li>誰來維護</li></ol>', 'ds', undefined, 'recap'),
        say('第一項講完了，打個勾'),
        choices(),
      ]);
      await s.page.waitForFunction(() =>
        document.querySelector('.wb-item[data-id="path"]').textContent.includes('✓')
        && !document.querySelector('.wb-item[data-id="path"] .wb-unrev'), null, { timeout: 8000 });
      // 改寫已存在的 notes 不動鏡頭：標題維持選項出現時的位置
      await still(s.page);
      assert.equal(await camera(), before, '第 2 回合改寫 notes 的 path：鏡頭不動');
    } finally {
      await s.close();
    }
  });
}

/** 頂部看得到的按鈕文字，和每個看得到的控制項（按鈕）方框。 */
const topControls = (page) => page.evaluate(() => {
  const out = [];
  for (const b of document.querySelectorAll('.wb-top-left button, .wb-top-right button')) {
    const r = b.getBoundingClientRect();
    if (r.width === 0 || r.height === 0 || getComputedStyle(b).visibility === 'hidden' || b.closest('.wb-toc-list')) continue;
    out.push({ text: b.textContent, box: { left: r.left, right: r.right, top: r.top, bottom: r.bottom } });
  }
  return out;
});
const overlap = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
const assertNoOverlap = (controls) => {
  for (let i = 0; i < controls.length; i++) {
    for (let j = i + 1; j < controls.length; j++) assert.ok(!overlap(controls[i].box, controls[j].box),
      `「${controls[i].text}」和「${controls[j].text}」重疊`);
  }
};
const MENU = ['自動', '手動', '1x', '1.5x', '2x', '教案'];

test('T68 720×900：頂部右邊只有「結束課程」和「⋯」，選單裡有自動／手動、速度、教案，點外面收起；1440×900 全部攤開', async () => {
  const s = await liveSession({ width: 720, height: 900 });
  try {
    const right = async () => (await topControls(s.page)).filter((c) => c.box.left > 480).map((c) => c.text);
    assert.deepEqual((await right()).sort(), ['⋯', '結束課程'].sort(), '右邊只留結束課程和 ⋯');
    assertNoOverlap(await topControls(s.page));
    await s.page.getByRole('button', { name: '⋯' }).click();
    for (const t of MENU) assert.equal(await s.page.getByRole('button', { name: t, exact: true }).isVisible(), true, `選單裡看得到「${t}」`);
    await s.page.getByRole('button', { name: '手動', exact: true }).click();
    assert.equal(await s.page.getByRole('button', { name: '手動', exact: true }).evaluate((b) => b.classList.contains('is-on')), true,
      '手動生效');
    assert.equal(await s.page.evaluate(() => JSON.parse(localStorage.getItem('whiteboard-tutor:settings')).manual), true);
    assert.equal(await s.page.getByRole('button', { name: '1x', exact: true }).isVisible(), true, '按了選項選單還開著');
    assertNoOverlap(await topControls(s.page));
    await s.page.mouse.click(360, 450);
    for (const t of MENU) assert.equal(await s.page.getByRole('button', { name: t, exact: true }).isVisible(), false, `點外面後「${t}」收起`);
    assertNoOverlap(await topControls(s.page));

    await s.page.setViewportSize({ width: 1440, height: 900 });
    await sleep(100);
    for (const t of [...MENU,
      '結束課程']) assert.equal(await s.page.getByRole('button', { name: t, exact: true }).isVisible(), true, `1440 寬時「${t}」攤開`);
    assert.equal(await s.page.getByRole('button', { name: '⋯' }).isVisible(), false, '1440 寬時沒有 ⋯');
    assertNoOverlap(await topControls(s.page));
  } finally {
    await s.close();
  }
});

/** 在頁面裡放一個函式，量每個 <li> 的圓點／編號看不看得到（::marker 的顏色是不是完全透明）；內容限制不讓頁面把字串當程式執行。 */
const addMarkers = (page) => page.evaluate(() => {
  window.__markers = (key) => [...document.querySelectorAll(`.wb-item[data-id="${key}"] li`)].map((li) => {
    const m = getComputedStyle(li, '::marker').color.match(/rgba?\(([^)]+)\)/);
    const alpha = m && m[1].split(',').length === 4 ? Number(m[1].split(',')[3]) : 1;
    return getComputedStyle(li).visibility !== 'hidden' && alpha > 0;
  });
});
const markers = (page, id) => page.evaluate((key) => window.__markers(key), id);

for (const tag of ['ul', 'ol']) {
  test(`T69 ?wcps=5 逐字寫出 <${tag}>：寫到第一項時第二項的${tag === 'ul' ? '圓點' : '編號'}看不到，寫完兩項都看得到`, async () => {
    const s = await liveSession({ width: 1200, height: 900, query: '?cps=1000&wcps=5' });
    try {
      await addMarkers(s.page);
      s.turn([w('list', `<${tag}><li>第一項</li><li>第二項</li></${tag}>`, 'ds', '設計系統'), choices()]);
      // 寫到第一項（第一項已經有字、第二項還沒有字）的那一刻量圓點
      const writing = await (await s.page.waitForFunction(() => {
        const lis = document.querySelectorAll('.wb-item[data-id="list"] li');
        if (lis.length !== 2 || !lis[0].querySelector('.wb-ch:not(.wb-unrev)')
          || lis[1].querySelector('.wb-ch:not(.wb-unrev)')) return null;
        return window.__markers('list');
      }, null, { timeout: 3000, polling: 10 })).jsonValue();
      assert.deepEqual(writing, [true, false], '寫到第一項時：第一項看得到、第二項看不到');
      await written(s.page, '.wb-item[data-id="list"]');
      assert.deepEqual(await markers(s.page, 'list'), [true, true], '寫完兩項都看得到');
    } finally {
      await s.close();
    }
  });
}

test('T70 file:// 開含收尾回合的 review.html：播到收尾講稿時畫面上沒有任何選項膠囊', async () => {
  const h = makeHome();
  const dir = newLesson(h);
  sendTurn(h, dir, [say('第一回合'), question('a', '<p>設計系統</p>', 'ds', '設計系統'), choices(['看比喻', '看細節'], 'quiz')]);
  h.run(['end', dir]);
  sendTurn(h, dir, [say('收尾：重點整理')], { final: true });
  const r = h.run(['export', dir]);
  assert.equal(r.status, 0, r.stderr);
  const context = await (await browser()).newContext({ locale: 'zh-TW', viewport: { width: 1400, height: 900 } });
  try {
    const page = await context.newPage();
    await page.goto(pathToFileURL(r.stdout.trim()).href + '?cps=200&wcps=1000');
    await page.waitForSelector('.wb-choice', { timeout: 8000 });
    // 收尾講稿出現的那一刻看選項
    const left =
      await (await page.waitForFunction(() => (document.querySelector('.wb-transcript').textContent === '收尾：重點整理'
      ? { n: document.querySelectorAll('.wb-choice').length } : null), null, { timeout: 8000, polling: 10 })).jsonValue();
    assert.equal(left.n, 0, '收尾講稿出現時沒有選項膠囊');
  } finally {
    await context.close();
  }
});

test('T70 即時白板頁按「結束課程」後播收尾回合：收尾講稿出現時沒有任何選項膠囊', async () => {
  const s = await liveSession({ width: 1200, height: 900 });
  try {
    s.turn([say('第一回合'), question('a', '<p>設計系統</p>', 'ds', '設計系統'), choices(['看比喻', '看細節'], 'quiz')]);
    await s.page.waitForSelector('.wb-choice');
    await s.page.getByRole('button', { name: '結束課程' }).click();
    await sleep(300);
    s.turn([say('收尾最後的話')], { final: true });
    const left =
      await (await s.page.waitForFunction(() => (document.querySelector('.wb-transcript').textContent === '收尾最後的話'
      ? { n: document.querySelectorAll('.wb-choice').length } : null), null, { timeout: 8000, polling: 10 })).jsonValue();
    assert.equal(left.n, 0, '收尾講稿出現時沒有選項膠囊');
  } finally {
    await s.close();
  }
});
