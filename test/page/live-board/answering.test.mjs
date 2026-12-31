// 終端機的白板頁：選項、快速回應、打字、點段落發問、請學習者寫，送出去的事件與面板的反應。
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { choices, say, question, events, sleep, VALID_BLUEPRINT } from '../../helpers.mjs';
import { liveSession, closeBrowser, status, transcript, uiTexts, assertUiTexts } from '../../browser.mjs';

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

test('T32 next 選項：A／B／C、快速回應還在；點 B 送出事件、出現準備中直到下一回合', async () => {
  const s = await liveSession();
  try {
    s.turn([w('a', '<p>開場</p>', 'redis_arch', 'R'), say('選一個'), choices(['看架構', '看比喻', '直接出題'])]);
    await s.page.waitForSelector('.wb-choice');
    assert.deepEqual(await s.page.locator('.wb-choice-letter').allInnerTexts(), ['A', 'B', 'C']);
    assert.equal(await s.page.locator('.wb-quick button').count(), 3);
    await s.page.locator('.wb-choice').nth(1).click();
    const ev = await untilEvent(s.dir, (e) => e.type === 'choice');
    assert.equal(ev.about, 'next');
    assert.equal(ev.forTurn, 1);
    assert.equal(ev.optionIndex, 1);
    assert.equal(ev.text, '看比喻');
    assert.equal(await s.page.locator('.wb-choice').count(), 0);
    await waitStatus(s.page, '老師正在準備…');
    await sleep(500);
    assert.equal(await status(s.page), '老師正在準備…');
    s.turn([say('好，來看比喻'), choices()]);
    await waitStatus(s.page, '');
  } finally {
    await s.close();
  }
});

test('T33 quiz 選項的事件 about 是 quiz；選項顯示中按「詳細一點」收起選項', async () => {
  const s = await liveSession();
  try {
    s.turn([question('a', '<p>考題</p>', 'redis_arch', 'R'), choices(['對', '錯'], 'quiz')]);
    await s.page.waitForSelector('.wb-choice');
    await s.page.locator('.wb-choice').first().click();
    assert.equal((await untilEvent(s.dir, (e) => e.type === 'choice')).about, 'quiz');
    s.turn([say('再一題'), question('b'), choices(['甲', '乙'], 'quiz')]);
    await s.page.waitForSelector('.wb-choice');
    await quick(s.page, '詳細一點');
    const ev = await untilEvent(s.dir, (e) => e.type === 'quick');
    assert.equal(ev.text, '詳細一點');
    assert.equal(await s.page.locator('.wb-choice').count(), 0);
    await waitStatus(s.page, '老師正在準備…');
  } finally {
    await s.close();
  }
});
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

test('T34 回合播到一半按「沒聽懂」：送 quick、剩下的立刻補完、不顯示剩下講稿與選項', async () => {
  const s = await liveSession({ query: '?cps=20' });
  try {
    await midTurn(s);
    await quick(s.page, '沒聽懂，換個方式講');
    const ev = await untilEvent(s.dir, (e) => e.type === 'quick');
    assert.equal(ev.text, '沒聽懂，換個方式講');
    await assertFlushed(s, '老師正在準備…');
    await sleep(500);
    assert.notEqual(await transcript(s.page), '不該出現的講稿');
  } finally {
    await s.close();
  }
});

test('T35 終端 say 打斷的反應同 T34；自己送出的訊息推回來不會再打斷下一回合', async () => {
  const s = await liveSession({ query: '?cps=20' });
  try {
    await midTurn(s);
    s.h.run(['say', s.dir, '聽不懂']);
    await assertFlushed(s, '老師正在準備…');
    // 自己送出：讓 POST 晚 1.5 秒才到 server，回音（帶自己 clientId 的 student）落在下一回合開始播之後，不能把它跳過
    s.turn([say('換個講法'), w('c', '<p>新的板書</p>'), { do: 'rest', seconds: 10 }, w('e', '<p>最後</p>'), choices()]);
    await s.page.waitForSelector('[data-id="c"]');
    await s.page.route('**/event', async (route) => {
      await sleep(1500);
      await route.continue();
    });
    await s.page.locator('.wb-input input').fill('還是不懂');
    await s.page.locator('.wb-input input').press('Enter');
    s.turn([say('第三回合開始了'), w('f', '<p>第三回合</p>'), { do: 'rest', seconds: 4 }, w('g', '<p>還在播</p>'), choices()]);
    await s.page.waitForSelector('[data-id="f"]');
    await untilEvent(s.dir, (e) => e.text === '還是不懂', 5000);
    await sleep(800);
    assert.equal(await s.page.locator('[data-id="g"]').count(), 0, '回音沒有把第三回合跳過');
  } finally {
    await s.close();
  }
});

test('T36 輸入框 Enter 送 chat、清空、不上白板；空白不送；503 時顯示送出失敗並放回文字', async () => {
  const s = await liveSession();
  try {
    s.turn([w('a', '<p>開場</p>', 'redis_arch', 'R'), choices()]);
    await s.page.waitForSelector('.wb-choice');
    const input = s.page.locator('.wb-input input');
    await input.fill('   ');
    await input.press('Enter');
    await sleep(300);
    assert.equal(events(s.dir).length, 1);
    await input.fill('為什麼是單執行緒？');
    await input.press('Enter');
    const ev = await untilEvent(s.dir, (e) => e.type === 'chat');
    assert.equal(ev.text, '為什麼是單執行緒？');
    assert.equal(await input.inputValue(), '');
    assert.doesNotMatch(await s.page.locator('.wb-world').innerText(), /為什麼是單執行緒/);
    // 等老師時回顯剛送出的那句，老師回應後收起
    assert.equal(await s.page.locator('.wb-echo').innerText(), '為什麼是單執行緒？');
    s.turn([say('回答'), choices()]);
    await waitStatus(s.page, '');
    assert.doesNotMatch(await s.page.locator('.wb-dock').innerText(), /為什麼是單執行緒/);
    await s.page.route('**/event', (route) => route.fulfill({ status: 503, body: '{}' }));
    await input.fill('這次會失敗');
    await input.press('Enter');
    await waitStatus(s.page, '送出失敗，請再試一次');
    assert.equal(await input.inputValue(), '這次會失敗');
    await sleep(3300);
    assert.equal(await status(s.page), '');
  } finally {
    await s.close();
  }
});

test('T37 點段發問送 item 事件；圖的 excerpt 是 caption；教案浮層', async () => {
  const s = await liveSession({ plan: false });
  try {
    await s.page.getByRole('button', { name: '教案' }).click();
    await s.page.waitForSelector('.wb-panel.is-open');
    assert.equal(await s.page.locator('.wb-panel pre').innerText(), '教案還沒寫好');
    await s.page.getByRole('button', { name: '關閉' }).click();
    assert.equal(await s.page.locator('.wb-panel.is-open').count(), 0);
    s.h.run(['plan', s.dir, '-'], { input: VALID_BLUEPRINT });
    const long = '<p>' + '字'.repeat(70) + '</p><p>第二段 &amp; 更多' + '尾'.repeat(20) + '</p>';
    s.turn([w('a', long, 'redis_arch', 'R'),
      { do: 'show', id: 'd', as: 'sketch', caption: 'Redis 管線圖',
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 680 380"><rect width="600" height="300" fill="#EFF8FF"/></svg>',
      board: 'redis_arch' }, choices()]);
    await s.page.waitForSelector('.wb-choice');
    await s.page.locator('[data-id="a"]').click();
    await s.page.waitForSelector('.wb-bubble.is-open');
    assert.deepEqual(await s.page.locator('.wb-bubble button').allInnerTexts(), ['解釋一下', '再簡單一點', '舉個例子']);
    await s.page.locator('.wb-bubble button', { hasText: '舉個例子' }).click();
    const ev = await untilEvent(s.dir, (e) => e.type === 'item');
    assert.equal(ev.text, '舉個例子');
    assert.equal(ev.target.board, 'redis_arch');
    assert.equal(ev.target.id, 'a');
    // 前 80 個 code point：70 字＋換行＋「第二段 & 更多」8 字＋1 個「尾」
    assert.equal(ev.target.excerpt, '字'.repeat(70) + '\n第二段 & 更多尾');
    s.turn([say('舉例'), choices()]);
    await s.page.waitForSelector('.wb-choice');
    await s.page.locator('[data-id="d"]').click();
    await s.page.locator('.wb-bubble button', { hasText: '解釋一下' }).click();
    const ev2 = await untilEvent(s.dir, (e) => e.type === 'item' && e.target.id === 'd');
    assert.equal(ev2.target.excerpt, 'Redis 管線圖');
    await s.page.getByRole('button', { name: '教案' }).click();
    await s.page.waitForSelector('.wb-panel.is-open');
    assert.equal(await s.page.locator('.wb-panel pre').textContent(), VALID_BLUEPRINT);
  } finally {
    await s.close();
  }
});

test('POST /event 回 409 時當成已經下課', async () => {
  const s = await liveSession();
  try {
    s.turn([w('a', '<p>開場</p>', 'redis_arch', 'R'), choices()]);
    await s.page.waitForSelector('.wb-choice');
    await s.page.route('**/event', (route) => route.fulfill({ status: 409, body: '{}' }));
    await quick(s.page, '沒聽懂，換個方式講');
    await waitStatus(s.page, '老師正在收尾…');
    assert.equal(await s.page.locator('.wb-input').isVisible(), false);
  } finally {
    await s.close();
  }
});

test('N6 終端機的白板頁：老師請學習者寫，送出是一筆 chat 事件；沒送成時寫的字還在', async () => {
  const s = await liveSession();
  try {
    s.turn([question('a', '<p>x + 3 = 10</p>', 'redis_arch', 'R'), say('換你算'), { ...choices(['先給我提示', '帶我看題目'], 'write') }]);
    const box = s.page.getByRole('textbox', { name: '寫下你的算式或想法' });
    await box.fill('x = 7\n因為 10 - 3 = 7');
    assertUiTexts(await uiTexts(s.page));
    await s.page.route('**/event', (route) => route.abort());
    await s.page.getByRole('button', { name: '交給老師' }).click();
    await waitStatus(s.page, '送出失敗，請再試一次');
    assert.equal(await box.inputValue(), 'x = 7\n因為 10 - 3 = 7');
    await s.page.unroute('**/event');
    await s.page.getByRole('button', { name: '交給老師' }).click();
    const ev = await untilEvent(s.dir, (e) => e.type === 'chat');
    assert.deepEqual([ev.text, ev.forTurn], ['x = 7\n因為 10 - 3 = 7', 1]);
    s.turn([say('對了'), choices()]);
    await s.page.waitForSelector('.wb-choice');
    assert.equal(await s.page.getByRole('textbox').count(), 1);
    assert.equal(await s.page.getByRole('textbox').getAttribute('placeholder'), '輸入訊息', '下一回合回到一般的輸入框');
  } finally {
    await s.close();
  }
});

test('N7c 寫好後跟教材一起交：算那一回合寫的；大框裡的草稿和等待時打的字都不會不見', async () => {
  const s = await liveSession();
  const ask = (turn) => [say(`第 ${turn} 題`), question(`q${turn}`, '<p>題目</p>', 'redis_arch', 'R'), choices(['先給我提示'], 'write')];
  try {
    s.turn(ask(1));
    const box = s.page.getByRole('textbox', { name: '寫下你的算式或想法' });
    await box.fill('寫到一半');
    await quick(s.page, '詳細一點');
    await waitStatus(s.page, '老師正在準備…');
    await s.page.getByPlaceholder('輸入訊息').fill('等的時候打的');
    s.turn(ask(2));
    await box.waitFor();
    assert.equal(await box.inputValue(), '寫到一半\n等的時候打的');
    await box.fill('x = 7');
    await s.page.getByRole('button', { name: '＋' }).click();
    await s.page.getByRole('button', { name: '貼網址' }).click();
    await s.page.getByPlaceholder(/貼上網址/).fill('https://example.com/a');
    await s.page.getByPlaceholder(/貼上網址/).press('Enter');
    const ev = await untilEvent(s.dir, (e) => e.type === 'material');
    assert.deepEqual([ev.text, ev.forTurn], ['x = 7', 2]);
    s.turn(ask(3));
    await box.waitFor();
    await s.page.getByRole('button', { name: '＋' }).click();
    await s.page.locator('input[type=file]').setInputFiles({ name: '算式.txt', mimeType: 'text/plain', buffer: Buffer.from('x') });
    assert.equal('forTurn' in await untilEvent(s.dir, (e) => e.material?.kind === 'file'), false, '沒寫字就不算回答');
  } finally {
    await s.close();
  }
});
