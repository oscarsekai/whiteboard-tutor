// 白板頁上的互動圖（T121–T129）：占位、隔離、壞掉換靜態圖、老師邊講邊操作。
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { choices, write, say, sleep, events } from '../../../helpers.mjs';
import { closeBrowser } from '../../../browser.mjs';
import { interactive, placeholder, diagram, widgetHtml, card, inside, num, usable, dragTo, said, settled, STEPS, board,
  session } from '../../../interactive-helpers.mjs';

after(closeBrowser);

const FAILED = '拖拖看甲和乙（互動圖沒做成，先看靜態圖）';

test('T121 前段的占位顯示「正在做互動圖…」和 caption；後段在原位換上，板書不動，下面的圖往下移', () => session(async (s, page) => {
  s.turn([say('先看字'), board, placeholder()], { part: true });
  const wait = page.locator(`${card()} .wb-widget-pending`);
  await wait.waitFor();
  assert.equal(await wait.innerText(), '正在做互動圖…');
  assert.equal(await wait.evaluate((el) => el.offsetHeight), 240);
  assert.equal(await page.locator(`${card()} figcaption`).innerText(), '拖拖看甲和乙');
  // 占位沒有提問選單
  await page.locator(`${card()} .wb-widget-pending`).hover();
  await sleep(100);
  assert.equal(await page.locator('.wb-bubble.is-open').count(), 0);
  await sleep(1200);
  const at = () => page.evaluate(() => ['t', 'w'].map((id) => {
    const r = document.querySelector(`[data-id="${id}"]`).getBoundingClientRect();
    return [Math.round(r.left), Math.round(r.top)];
  }));
  const before = await at();
  const placed = () => page.locator(card('t')).evaluate((el) => [el.offsetLeft, el.offsetTop, el.offsetHeight]);
  const spot = await placed();
  s.turn([interactive('w', { height: 300 }), diagram('d'), choices()]);
  await usable(page);
  await page.waitForSelector(card('d'));
  assert.equal(await wait.count(), 0);
  const boxes = await page.evaluate(() =>
    ['w', 'd'].map((id) => { const el = document.querySelector(`[data-id="${id}"]`); return [el.offsetTop, el.offsetHeight]; }));
  assert.ok(boxes[1][0] >= boxes[0][0] + boxes[0][1] + 30, JSON.stringify(boxes));
  assert.deepEqual(
    await page.evaluate(() => { const f = document.querySelector('iframe');
    return [f.offsetWidth, f.offsetHeight, f.getAttribute('sandbox')]; }), [480, 300, 'allow-scripts']);
  await sleep(1200);
  const now = await at();
  assert.deepEqual(await placed(), spot, '板書在白板上的位置不變');
  assert.equal(now[1][0], before[1][0]);
  assert.equal(now[0][1] - now[1][1], before[0][1] - before[1][1], '板書和圖的相對位置不變');
}));

test('T122 拖動滑桿：圖裡的結果跟著變，事件紀錄沒有增加', () => session(async (s, page) => {
  s.turn([board, interactive(), choices()]);
  await usable(page);
  const before = events(s.dir).length;
  const width = () => inside(page).locator('#bar').evaluate((el) => el.offsetWidth);
  const w0 = await width();
  await dragTo(page, 'a', 80);
  assert.ok(await width() > w0 * 3);
  await sleep(200);
  assert.equal(events(s.dir).length, before);
}));

test('T123 隔離：讀不到白板頁與 localStorage；fetch 與圖片連不出去，測試服務沒收到請求', async () => {
  const hits = [];
  const srv = http.createServer((req, res) => { hits.push(req.url); res.writeHead(200, { 'access-control-allow-origin': '*' }).end('x'); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  try {
    await session(async (s, page) => {
      s.turn([interactive('w', { html: widgetHtml(`
const log = (k, v) => { const el = document.createElement('u'); el.id = k; el.textContent = v; document.body.append(el); };
try { log('dom', parent.document.title); } catch { log('dom', '擋住'); }
try { log('ls', String(localStorage.length)); } catch { log('ls', '擋住'); }
fetch('${base}/fetch').then(() => log('fetch', '通了'), () => log('fetch', '擋住'));
const img = new Image(); img.onload = () => log('img', '通了'); img.onerror = () => log('img', '擋住'); img.src = '${base}/img';
const ok = new Image(); ok.onload = () => log('data', '通了'); ok.onerror = () => log('data', '擋住');
ok.src = 'data:image/gif;base64,R0lGODlhAQABAAAAACw=';
`, `<div style="background:url(${base}/css);height:4px"></div>`) }), choices()]);
      await usable(page);
      for (const [k, v] of [['dom', '擋住'], ['ls', '擋住'], ['fetch', '擋住'],
        ['img', '擋住']]) assert.equal(await inside(page).locator(`#${k}`).textContent(), v, k);
      await inside(page).locator('#data').waitFor({ state: 'attached' });
      await sleep(300);
      assert.deepEqual(hits, []);
    });
  } finally {
    srv.close();
  }
});

/** 換成靜態圖之後該有的樣子。 */
async function assertStatic(page, label) {
  await page.waitForSelector(`${card()} #static-box`, { timeout: 5000 });
  assert.equal(await page.locator(`${card()} iframe`).count(), 0, label);
  assert.equal(await page.locator(`${card()} .wb-widget-ask`).count(), 0, label);
  assert.equal(await page.locator(`${card()} figcaption`).innerText(), FAILED, label);
}

test('T124 不回報、載入時出錯、沒接住的 Promise、回報後跳走：都換成靜態圖，講解與選項照常', async () => {
  const never = '<script>const x = () => { board.report({a:1}, "x"); board.onSet(() => {}); };</script>';
  const cases = {
    不回報: { html: never, slow: true },
    載入時丟出錯誤: { html: widgetHtml("throw new Error('壞了');") },
    沒接住的Promise: { html: never.replace('</script>', "Promise.reject(new Error('壞了'));</script>") },
    回報後跳到別的網址: { html: widgetHtml("setTimeout(() => { location.href = 'about:blank'; }, 300);") },
    回報後馬上跳走: { html: `${widgetHtml()}<script>location.href = 'data:text/html,hi';</script>` },
    三秒後才回報: { html: widgetHtml().replace(/\nshow\(\);\n/, '\nsetTimeout(show, 3600);\n'), slow: true },
  };
  await Promise.all(Object.entries(cases).map(([label, { html, slow }]) => session(async (s, page) => {
    const t0 = Date.now();
    await s.turnInBackground([board, interactive('w', { html, walk: [{ set: { a: 90 }, words: '照樣講這一句。' }] }), choices()]);
    await assertStatic(page, label);
    if (slow) assert.ok(Date.now() - t0 >= 2900, `${label}：等滿 3 秒`);
    await said(page, '照樣講這一句。');
    await page.waitForSelector('.wb-choice');
    await sleep(1200);
    await assertStatic(page, `${label}（之後不換回來）`);
    await page.locator(`${card()} svg`).hover();
    await page.waitForSelector('.wb-bubble.is-open');
  })));
});

test('T125 回報過之後才丟出錯誤：互動圖留著，還能操作', () => session(async (s, page) => {
  s.turn([interactive('w',
    { html: widgetHtml("setTimeout(() => { throw new Error('晚了'); }, 200); setTimeout(() => Promise.reject(new Error('晚了')), 250);") }),
    choices()]);
  await usable(page);
  await sleep(600);
  await dragTo(page, 'a', 70);
}));

/** 每 15ms 記一次 a、b 與目前那句講解唸到幾成。 */
const record = (page) => page.evaluate(() => {
  window.__v = [];
  window.addEventListener('message', (e) => {
    const r = e.data?.report;
    if (!r) return;
    const chars = [...document.querySelectorAll('.wb-transcript .wb-kc')];
    window.__v.push(
      { ...r.values, say: document.querySelector('.wb-transcript').textContent,
      read: chars.filter((c) => c.classList.contains('is-read')).length / (chars.length || 1) });
  });
});

test('T126 老師操作：第一句時移到第一步的目標，講完才動第二步；看得到中間值，六成時已經到；兩個都設到', () => session(async (s, page) => {
  await record(page);
  s.turn([interactive('w', { walk: STEPS }), choices()]);
  await page.waitForSelector('.wb-choice', { timeout: 15000 });
  await settled(page, { a: 80, b: 60 });
  assert.equal(await inside(page).locator('#vm').textContent(), '快');
  const v = await page.evaluate(() => window.__v);
  const first = v.filter((x) => x.say === STEPS[0].words);
  const second = v.filter((x) => x.say === STEPS[1].words);
  assert.ok(new Set(first.map((x) => x.a)).size >= 10, `中間值：${first.map((x) => x.a)}`);
  assert.ok(first.every((x) => x.b === 20), '第一句時乙不動');
  assert.ok(first.at(-1).a === 80 && first.find((x) => x.a === 80).read <= 0.65, JSON.stringify(first.at(-1)));
  assert.ok(second.every((x) => x.a === 80) && second.length >= 10);
  assert.equal(second[0].mode, '快', '不是數字的直接設定');
}, { query: '?cps=5&wcps=1000' }));

test('T126b 沒有 walk 的停在起始狀態；沒收到回報前不往下播', () => session(async (s, page) => {
  s.turn([interactive('w', { html: widgetHtml().replace(/\nshow\(\);\n/, '\nsetTimeout(show, 1200);\n') }), say('圖好了才講'), choices()]);
  await page.waitForSelector(`${card()} iframe`);
  await sleep(700);
  assert.equal(await page.locator('.wb-transcript').textContent(), '');
  await said(page, '圖好了才講');
  await usable(page);
  await sleep(300);
  await settled(page, { a: 10, b: 20 });
}));

test('T127 老師操作到一半，學習者按下滑鼠：數值不再自己變，講解照樣一句一句出現', () => session(async (s, page) => {
  s.turn([interactive('w', { walk: STEPS }), choices()]);
  await said(page, STEPS[0].words);
  await page.waitForFunction(() => document.querySelectorAll('.wb-kc.is-read').length >= 2);
  const box = await inside(page).locator('#va').boundingBox();
  await page.mouse.move(box.x + 2, box.y + 5);
  await page.mouse.down();
  await page.mouse.up();
  await sleep(50);
  const a = await num(page, 'a');
  assert.ok(a > 10 && a < 80, `停在中間：${a}`);
  await said(page, STEPS[1].words);
  await page.waitForSelector('.wb-choice', { timeout: 10000 });
  await settled(page, { a, b: 20 });
}, { query: '?cps=4&wcps=1000' }));

test('T128 沒碰過就被跳過（送出一般問題、空白鍵、新回合到達、還沒回報就跳過）：都停在老師的最後位置', async () => {
  const steps = [...STEPS, { set: { a: 30 }, words: '最後再把甲調回來一點。' }];
  const cases = {
    送出一般問題: async (s, page) => {
      await page.locator('.wb-input input').fill('等一下');
      await page.locator('.wb-input input').press('Enter');
    },
    空白鍵: async (s, page) => { await page.keyboard.press(' '); },
    新回合: (s) => s.turnInBackground([say('新的一回合'), choices()]),
  };
  await Promise.all(Object.entries(cases).map(([label, skip]) => session(async (s, page) => {
    await s.turnInBackground([interactive('w', { walk: steps }), choices()]);
    await said(page, STEPS[0].words);
    await sleep(300);
    await skip(s, page);
    await settled(page, { a: 30, b: 60 }).catch((e) => assert.fail(`${label}：${e.message}`));
    await sleep(1500);
    await settled(page, { a: 30, b: 60 }).catch((e) => assert.fail(`${label}（之後不再動）：${e.message}`));
  }, { query: '?cps=3&wcps=1000' })));
  await session(async (s, page) => {
    s.turn([interactive('w', { walk: steps, html: widgetHtml().replace(/\nshow\(\);\n/, '\nsetTimeout(show, 1500);\n') }), choices()]);
    await page.waitForSelector(`${card()} iframe`);
    await sleep(500);
    await page.keyboard.press(' ');
    await usable(page);
    await settled(page, { a: 30, b: 60 });
  }, { query: '?cps=3&wcps=1000' });
});

test('T128b 手動步進：按鍵看下一步不算跳過，每一步都照樣操作', () => session(async (s, page) => {
  await page.locator('[data-mode="manual"]').click();
  s.turn([interactive('w', { walk: STEPS }), choices()]);
  await usable(page);
  await sleep(600);
  await page.keyboard.press('ArrowRight');
  await said(page, STEPS[0].words);
  await settled(page, { a: 80, b: 20 });
  await sleep(200);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await said(page, STEPS[1].words);
  await settled(page, { a: 80, b: 60 });
}, { query: '?cps=20&wcps=1000' }));

test('T129 學習者先碰過，再送出一則問題：維持學習者調的數值', () => session(async (s, page) => {
  s.turn([interactive('w', { walk: STEPS }), choices()]);
  await said(page, STEPS[0].words);
  const a = await dragTo(page, 'a', 45);
  await page.locator('.wb-input input').fill('等一下');
  await page.locator('.wb-input input').press('Enter');
  await sleep(500);
  await settled(page, { a, b: 20 });
}, { query: '?cps=3&wcps=1000' }));
