// 終端機的白板頁：重新整理、斷線重連、固定文字、下課。
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { choices, say, events, sleep } from '../../helpers.mjs';
import { liveSession, closeBrowser, ownClock, status, transcript, uiTexts, assertUiTexts } from '../../browser.mjs';
import { startServer } from '../../server-helpers.mjs';

after(closeBrowser);
const w = (id, html, board = 'redis_arch', title) => ({ do: 'note', id, board, place: 'body', html, ...(title ? { title } : {}) });

async function untilEvent(dir, pred, timeout = 3000) {
  const t0 = Date.now();
  for (;;) {
    const ev = events(dir).find(pred);
    if (ev) return ev;
    if (Date.now() - t0 > timeout) throw new Error('等不到事件');
    await sleep(30);
  }
}

/** 快速回應收在「舉手」裡：先按舉手再按那一個。 */
async function quick(page, name) {
  await page.getByRole('button', { name: '舉手' }).click();
  await page.getByRole('button', { name }).click();
}
const waitStatus = (page, text, timeout = 5000) =>
  page.waitForFunction((t) => document.querySelector('.wb-status').textContent === t, text, { timeout });
const longTurn = () => [
  say('第一段講稿'),
  w('a', '<p>第一段板書</p>', 'redis_arch', 'R'),
  { do: 'rest', seconds: 10 },
  w('b', '<p>第二段板書</p>'),
  { do: 'show', id: 'd', as: 'sketch',
    svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 680 380"><rect width="10" height="10"/></svg>', board: 'redis_arch' },
  say('不該出現的講稿'),
  choices(['不該出現', '也不該']),
];

async function midTurn(s) {
  s.turn(longTurn());
  await s.page.waitForSelector('[data-id="a"]');
  await sleep(200);
  assert.equal(await s.page.locator('[data-id="b"]').count(), 0);
}

async function assertFlushed(s, statusText) {
  await s.page.waitForSelector('[data-id="b"]', { timeout: 1000 });
  await s.page.waitForSelector('[data-id="d"] svg', { timeout: 1000 });
  assert.notEqual(await transcript(s.page), '不該出現的講稿');
  assert.equal(await s.page.locator('.wb-choice').count(), 0);
  await waitStatus(s.page, statusText);
}

test('T38 重新整理：面板依狀況顯示、設定保留、不重複；斷線重連不重套、斷線期間的回合排在後面', async () => {
  const s = await liveSession({ query: '?cps=1000', plan: true });
  try {
    await waitStatus(s.page, '老師正在備課…');
    await s.page.getByRole('button', { name: '手動' }).click();
    await s.page.getByRole('button', { name: '2x' }).click();
    s.turn([w('a', '<p>重點一</p>', 'redis_arch', 'R'), { do: 'mark', with: 'marker', on: 'a', color: 'yellow', words: '重點一' }, say('第一段'),
      say('最後一段'), choices(['甲', '乙'])]);
    s.turn([w('b', '<p>第二塊</p>', 'food', '美食街'), say('第二回合最後一段'), choices(['丙', '丁', '戊'])]);
    await s.page.reload();
    await s.page.waitForSelector('[data-id="b"]');
    assert.equal(await s.page.locator('[data-id="a"]').count(), 1);
    assert.equal(await s.page.locator('.wb-hl').count(), 1);
    assert.equal(await transcript(s.page), '第二回合最後一段');
    assert.deepEqual(await s.page.locator('.wb-choice-text').allInnerTexts(), ['丙', '丁', '戊']);
    assert.equal(await status(s.page), '');
    assert.ok(await s.page.locator('[data-mode="manual"]').evaluate((b) => b.classList.contains('is-on')));
    assert.ok(await s.page.locator('[data-speed="2"]').evaluate((b) => b.classList.contains('is-on')));
    // 鏡頭 100%：1400 寬放得下 main＋visual，最後一條指令的白板兩欄整組置中，板書欄中心在 556（側欄占 240）
    const food = await s.page.locator('.wb-space[data-board="food"] .wb-main')
      .evaluate((el) => { const r = el.getBoundingClientRect(); return (r.left + r.right) / 2; });
    assert.ok(Math.abs(food - 556) <= 20, `鏡頭在最後一條指令的白板：${food}`);

    await s.page.locator('.wb-choice').first().click();
    await untilEvent(s.dir, (e) => e.type === 'choice');
    await s.page.reload();
    await waitStatus(s.page, '老師正在準備…');
    assert.equal(await s.page.locator('.wb-choice').count(), 0);
  } finally {
    await s.close();
  }
});

test('T38 斷線期間顯示連線中斷；重連後不重套已收的指令，斷線期間的回合接在後面播', async () => {
  const s = await liveSession({ query: '?cps=1.5' });
  try {
    // 講稿停著等：server 關掉再開要多久看電腦忙不忙，不能跟講稿賽跑
    const clock = await ownClock(s.page);
    // 講稿和書寫並行：a、b 各放在講稿後面，出現時間跟以前一樣（a 跟「五六七八九十」一起、b 等它停留完）
    s.turn([say('一二三四'), say('五六七八九十'), w('a', '<p>甲</p>', 'redis_arch', 'R'), say('七'), w('b', '<p>乙</p>'), choices()]);
    await clock.until(() => document.querySelector('[data-id="a"]'), null, '甲出現');
    // 先把鏡頭拖開，重連後鏡頭要停在拖過的位置（沒有被重設）
    await s.page.waitForTimeout(1100);
    await s.page.mouse.move(600, 300);
    await s.page.mouse.down();
    await s.page.mouse.move(660, 340, { steps: 4 });
    await s.page.mouse.up();
    const camera = () => s.page.locator('.wb-world').evaluate((el) => el.style.transform);
    const before = await camera();
    const port = s.s.port;
    await s.s.stop();
    await waitStatus(s.page, '連線中斷，重新連線中…');
    s.turn([w('c', '<p>斷線時寫的</p>'), choices(['x', 'y'])], {});
    s.s = await startServer(s.h, s.dir, ['--port', String(port)]);
    await s.page.waitForFunction(() => document.querySelector('.wb-status').textContent !== '連線中斷，重新連線中…', null, { timeout: 5000 });
    assert.equal(await s.page.locator('[data-id="a"]').count(), 1);
    assert.equal(await s.page.locator('[data-id="c"]').count(), 0, '斷線期間的回合排在後面');
    assert.equal(await transcript(s.page), '五六七八九十');
    assert.equal(await camera(), before, '重連沒有重設鏡頭');
    await clock.resume();
    await s.page.waitForSelector('[data-id="b"]', { timeout: 8000 });
    await s.page.waitForSelector('[data-id="c"]', { timeout: 5000 });
    assert.equal(await s.page.locator('[data-id="a"]').count(), 1);
    await s.page.waitForFunction(() => [...document.querySelectorAll('.wb-choice-text')].map((e) => e.textContent).join() === 'x,y');
  } finally {
    await s.close();
  }
});

test('T40 介面固定文字都在表裡', async () => {
  const s = await liveSession();
  try {
    assertUiTexts(await uiTexts(s.page));
    assert.equal(await s.page.title(), 'Redis 為什麼快？', '分頁標題是課程標題（課程內容）');
    s.turn([w('a', '<p>開場</p>', 'redis_arch', 'R'), say('選'), choices(['一', '二', '三'])]);
    await s.page.waitForSelector('.wb-choice');
    await s.page.getByRole('button', { name: '收起側欄' }).click();
    assertUiTexts(await uiTexts(s.page));
    await s.page.getByRole('button', { name: '打開側欄' }).click();
    assertUiTexts(await uiTexts(s.page));
    await s.page.locator('[data-id="a"]').click();
    await s.page.waitForSelector('.wb-bubble.is-open');
    assertUiTexts(await uiTexts(s.page));
    await s.page.getByRole('button', { name: '教案' }).click();
    assertUiTexts(await uiTexts(s.page));
    await s.page.getByRole('button', { name: '關閉' }).click();
    await s.page.getByRole('button', { name: '暫停' }).click();
    assertUiTexts(await uiTexts(s.page));
  } finally {
    await s.close();
  }
});

async function assertEndedUi(s) {
  for (const sel of ['.wb-input', '.wb-quick', '.wb-raise',
    '.wb-end']) assert.equal(await s.page.locator(sel).isVisible(), false, `${sel} 隱藏`);
  await s.page.locator('[data-id="a"]').click({ force: true });
  await sleep(200);
  assert.equal(await s.page.locator('.wb-bubble.is-open').count(), 0, '點段落不跳氣泡');
}

async function finalTurnPlays(s) {
  s.turn([w('sum', '<p>重點整理</p>'), say('收尾第一段'), say('收尾最後一段')], { final: true });
  await s.page.waitForSelector('[data-id="sum"]');
  await waitStatus(s.page, '已下課', 8000);
  assert.equal(await transcript(s.page), '收尾最後一段');
}

test('T46 按「結束課程」：送 lesson_ended、補完、隱藏輸入、收尾中；收尾回合照播完顯示已下課；重新整理仍是已下課', async () => {
  const s = await liveSession({ query: '?cps=20' });
  try {
    await midTurn(s);
    await s.page.getByRole('button', { name: '結束課程' }).click();
    await untilEvent(s.dir, (e) => e.name === 'lesson_ended');
    await assertFlushed(s, '老師正在收尾…');
    await assertEndedUi(s);
    await finalTurnPlays(s);
    await s.page.reload();
    await waitStatus(s.page, '已下課');
    assert.equal(await transcript(s.page), '收尾最後一段');
    await assertEndedUi(s);
  } finally {
    await s.close();
  }
});

test('T47 終端 end 的反應同 T46；收尾後 stop 不顯示連線中斷；剛寫入就 stop 也收得到全部收尾指令', async () => {
  const s = await liveSession({ query: '?cps=20' });
  try {
    await midTurn(s);
    s.h.run(['end', s.dir]);
    await assertFlushed(s, '老師正在收尾…');
    await assertEndedUi(s);
    await finalTurnPlays(s);
    s.h.run(['stop', s.dir]);
    await sleep(1500);
    assert.equal(await status(s.page), '已下課');
  } finally {
    await s.close();
  }
  const s2 = await liveSession({ query: '?cps=200' });
  try {
    s2.turn([w('a', '<p>開場</p>', 'redis_arch', 'R'), choices()]);
    await s2.page.waitForSelector('.wb-choice');
    s2.h.run(['end', s2.dir]);
    await waitStatus(s2.page, '老師正在收尾…');
    s2.turn([w('s1', '<p>一</p>'), w('s2', '<p>二</p>'), say('最後的話')], { final: true });
    s2.h.run(['stop', s2.dir]);
    await s2.page.waitForSelector('[data-id="s2"]', { timeout: 5000 });
    await waitStatus(s2.page, '已下課', 5000);
    assert.equal(await transcript(s2.page), '最後的話');
  } finally {
    await s2.close();
  }
});
