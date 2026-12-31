// 複習包：T41、T42。
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { makeHome, newLesson, choices, question, say, sendTurn, sleep, write } from '../helpers.mjs';
import { browser, closeBrowser, uiTexts, assertUiTexts, safeTop, written } from '../browser.mjs';

after(closeBrowser);

/** 一堂三回合加收尾的課：第 1 回合點了 B、第 2 回合打字沒點選項、第 3 回合換新白板。 */
function buildLesson({ extra = [] } = {}) {
  const h = makeHome();
  const dir = newLesson(h);
  const addEvent = (fields) => {
    const file = path.join(dir, 'events.jsonl');
    const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
    const seq = lines.length + 1;
    fs.appendFileSync(file, JSON.stringify({ seq, timestamp: new Date().toISOString(), ...fields }) + '\n');
  };
  sendTurn(
    h, dir, [say('第一回合開場'), write('a', '<p>Redis 架構重點</p>', 'redis_arch', 'Redis 架構'), say('第一回合被打斷沒顯示的講稿'), choices(['看比喻', '看細節'])],
  );
  addEvent({ turn: 1, name: 'learner_said', type: 'choice', text: '看細節', about: 'next', forTurn: 1, optionIndex: 1 });
  sendTurn(h, dir, [say('第二回合'), write('b', '<p>細節</p>'), ...extra, choices(['再一次', '下一步'])]);
  addEvent({ turn: 2, name: 'learner_said', type: 'chat', text: '學習者私下的發問' });
  sendTurn(
    h, dir,
    [
      say('換個比喻'), write('c', '<p>美食街只有一個收銀台</p>', 'food_court', '美食街比喻'), question('q', '<p>一個收銀台比較慢？</p>', 'food_court'),
      choices(['對', '錯'], 'quiz'),
    ],
  );
  h.run(['end', dir]);
  sendTurn(h, dir, [say('收尾：重點整理')], { final: true });
  const r = h.run(['export', dir]);
  assert.equal(r.status, 0, r.stderr);
  return { h, dir, file: r.stdout.trim() };
}

async function openReview(file, query = '?cps=200') {
  // 板書逐字寫出：沒帶 wcps 時補上，讓不測書寫速度的斷言跟以前一樣
  if (!/[?&]wcps=/.test(query)) query += '&wcps=1000';
  const context = await (await browser()).newContext({ viewport: { width: 1400, height: 900 } });
  const requests = [];
  context.on('request', (r) => requests.push(r.url()));
  await context.addInitScript(() => {
    window.__tl = [];
    new MutationObserver((muts) => {
      const now = performance.now();
      for (const m of muts) {
        const tr = document.querySelector('.wb-transcript');
        if (tr && (m.target === tr || tr.contains(m.target))) window.__tl.push({ kind: 'say', key: tr.textContent, t: now });
        for (const n of m.addedNodes) if (n.nodeType === 1 && n.classList?.contains('wb-item'))
          window.__tl.push({ kind: 'item', key: n.dataset.id, t: now });
        for (const n of m.addedNodes) if (n.nodeType === 1 && n.classList?.contains('wb-choice'))
          window.__tl.push({ kind: 'choice', key: n.textContent, t: now });
      }
    }).observe(document, { childList: true, subtree: true, characterData: true });
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e));
  await page.goto(pathToFileURL(file).href + query);
  const at = async (kind, key, timeout = 15000) => {
    await page.waitForFunction(([k, v]) => window.__tl.some((e) => e.kind === k && e.key === v), [kind, key], { timeout });
    return page.evaluate(([k, v]) => window.__tl.find((e) => e.kind === k && e.key === v).t, [kind, key]);
  };
  return { page, context, requests, errors, at };
}

test('T41 複習包：從頭自動播、選項標記、手動、全部顯示、目錄跳轉、控制項', async () => {
  const { file } = buildLesson();
  const r = await openReview(file);
  try {
    const { page, at } = r;
    // 開啟時白板是空的：第一個元素在第一段講稿出現之後才出現
    const firstItem = await at('item', 'a');
    const firstSay = await at('say', '第一回合開場');
    assert.ok(firstItem >= firstSay, `${firstItem - firstSay}ms`);
    assert.equal(await page.evaluate(() => window.__tl.filter((e) => e.kind === 'item')[0].key), 'a');
    await at('say', '第一回合被打斷沒顯示的講稿');
    // 第 1 回合：全部選項顯示，點過的 B 有標記；點了沒反應
    await at('choice', 'A看比喻');
    const marks = await page.locator('.wb-choice').evaluateAll((els) => els.map((e) => [e.textContent, e.classList.contains('is-chosen')]));
    assert.deepEqual(marks, [['A看比喻', false], ['B看細節', true]]);
    await page.locator('.wb-choice').first().click({ force: true });
    const choiceShown = await at('choice', 'A看比喻');
    const next = await at('say', '第二回合');
    assert.ok(Math.abs(next - choiceShown - 2000) <= 400, `選項停留約 2 秒：${next - choiceShown}`);
    await at('choice', 'A再一次');
    assert.equal(await page.locator('.wb-choice.is-chosen').count(), 0, '沒點選項的回合不標記');
    assert.doesNotMatch(await page.locator('body').innerText(), /學習者私下的發問/);
    for (const sel of ['.wb-input', '.wb-quick', '.wb-end']) assert.equal(await page.locator(sel).count(), 0, `${sel} 不存在`);
    await page.locator('[data-id="a"]').click();
    assert.equal(await page.locator('.wb-bubble.is-open').count(), 0);
    assertUiTexts(await uiTexts(page));

    // 手動：不按鍵就不往下
    await page.getByRole('button', { name: '手動' }).click();
    // 手動時選項的停留也不倒數：按鍵一步步走到下一段講稿
    while ((await page.locator('.wb-transcript').textContent()) !== '換個比喻') {
      await page.keyboard.press('ArrowRight');
      await sleep(100);
    }
    // 講稿和書寫並行：c 跟「換個比喻」一起出現；手動時之後不按鍵就不往下（選項不出現）
    await page.waitForSelector('[data-id="c"]', { timeout: 2000 });
    await sleep(1500);
    assert.equal(await page.locator('.wb-choice-text', { hasText: '對' }).count(), 0, '手動時不自動往下');
    // 剛好按三次：先放行 c 畫完後的手動停頓，再放行題目畫完後的，最後結束「換個比喻」這段講稿
    assert.equal(await page.locator('[data-id="q"]').count(), 0, '題目還沒出現');
    await page.keyboard.press('ArrowRight');
    await page.waitForSelector('[data-id="q"]', { timeout: 2000 });
    await sleep(300);
    await page.keyboard.press('ArrowRight');
    await sleep(300);
    assert.equal(await page.locator('.wb-choice-text', { hasText: '對' }).count(), 0, '講稿還在等按鍵');
    await page.keyboard.press('ArrowRight');
    await page.waitForSelector('.wb-choice-text:has-text("對")', { timeout: 2000 });

    // 控制項都能用
    await page.getByRole('button', { name: '2x' }).click();
    assert.ok(await page.locator('[data-speed="2"]').evaluate((b) => b.classList.contains('is-on')));
    await page.getByRole('button', { name: '暫停' }).click();
    await page.getByRole('button', { name: '繼續' }).click();
    const pct = await page.locator('.wb-zoom-pct').innerText();
    await page.getByRole('button', { name: '放大' }).click();
    assert.notEqual(await page.locator('.wb-zoom-pct').innerText(), pct);
    await page.getByRole('button', { name: '教案' }).click();
    await page.waitForSelector('.wb-panel.is-open');
    assert.match(await page.locator('.wb-panel pre').textContent(), /^## 學完能做到什麼/);
    await page.getByRole('button', { name: '關閉' }).click();

    await page.getByRole('button', { name: '全部顯示' }).click();
    for (const id of ['a', 'b', 'c']) assert.equal(await page.locator(`[data-id="${id}"]`).count(), 1);
    assert.equal(await page.locator('.wb-space').count(), 2);
    assert.deepEqual(r.errors, []);
  } finally {
    await r.context.close();
  }
});

test('T41 複習包目錄列出全部白板；跳到還沒播到的白板：之前的內容立刻畫好、鏡頭移過去、繼續自動播', async () => {
  const { file } = buildLesson();
  const r = await openReview(file, '?cps=6');
  try {
    const { page, at } = r;
    await at('item', 'a');
    assert.equal(await page.getByRole('button', { name: '收起側欄' }).isVisible(), true, '寬螢幕第一次打開時側欄是開的');
    assert.deepEqual(await page.locator('.wb-toc-list button').allInnerTexts(), ['Redis 架構', '美食街比喻']);
    assert.equal(await page.locator('[data-id="b"]').count(), 0);
    await page.locator('.wb-toc-list button', { hasText: '美食街比喻' }).click();
    await page.waitForSelector('[data-id="b"]', { timeout: 500 });
    await page.waitForSelector('[data-id="c"]', { timeout: 2000 });
    await sleep(1200);
    // 鏡頭 100%：側欄 240 以外的 1160 寬放得下 main＋visual（1032），兩欄整組置中，板書欄（寬 504）中心在 556
    const rect = await page.locator('.wb-space[data-board="food_court"]').evaluate((el) => el.getBoundingClientRect().toJSON());
    const col = await page.locator('.wb-space[data-board="food_court"] .wb-main').evaluate((el) => {
      const r = el.getBoundingClientRect();
      return (r.left + r.right) / 2;
    });
    assert.ok(Math.abs(col - 556) <= 20 && Math.abs(rect.top - await safeTop(page)) <= 20, JSON.stringify({ rect, col }));
    await at('say', '收尾：重點整理', 15000);
  } finally {
    await r.context.close();
  }
});

test('T42 單檔、程式裡沒有 EventSource、內容含 </script> 照常開；不請求任何網址，手寫字型在檔案裡', async () => {
  const { file } = buildLesson({
    extra: [say('看 </script> 與 EventSource 這兩個字'), write('x', '<p><code>&lt;/script&gt;</code> EventSource</p>')],
  });
  const html = fs.readFileSync(file, 'utf8');
  const withoutData = html.replace(/<script type="application\/json" id="wb-data">[\s\S]*?<\/script>/, '');
  assert.notEqual(withoutData, html);
  assert.doesNotMatch(withoutData, /EventSource/);
  assert.doesNotMatch(html.match(/<script type="application\/json" id="wb-data">([\s\S]*?)<\/script>/)[1], /</);
  const r = await openReview(file, '?cps=1000');
  try {
    await r.at('say', '看 </script> 與 EventSource 這兩個字');
    await written(r.page, '[data-id="x"]');
    assert.equal((await r.page.locator('[data-id="x"]').innerText()).trim(), '</script> EventSource');
    await r.at('say', '收尾：重點整理', 30000);
    assert.deepEqual(r.requests.filter((u) => !/^(file|data):/.test(u)), []);
    assert.ok(await r.page.evaluate(() => [...document.fonts].some((f) => /Iansui/.test(f.family) && f.status === 'loaded')), '手寫字型');
    assert.deepEqual(r.errors, []);
  } finally {
    await r.context.close();
  }
});
