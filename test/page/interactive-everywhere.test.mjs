// 三種網頁打開同一張互動圖：T12；關掉網路打開複習包：T13。
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { closeBrowser as closeOther, liveSession, browser, rect } from '../browser.mjs';
import { choices, commands, events, say, sleep, write } from '../helpers.mjs';
import { closeBrowser, contract, withHome } from '../home-helpers.mjs';
import { until } from '../fake-teacher.mjs';
import { ask, board, chip, dragTo, inside, interactive, usable, widgetHtml } from '../interactive-helpers.mjs';

after(async () => {
  await closeBrowser();
  await closeOther();
});

/** 代表外部網站的本機 server，記下誰連過來。 */
async function outside(fn) {
  const hits = [];
  const srv = http.createServer((req, res) => {
    hits.push(req.url);
    res.writeHead(200, { 'access-control-allow-origin': '*' }).end('x');
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  try {
    await fn(`http://127.0.0.1:${srv.address().port}`, hits);
  } finally {
    srv.close();
  }
}
/** 會偷連外面的互動圖；連完在圖裡寫下結果。 */
const sneaky = (base) => interactive('w', { html: widgetHtml(`
const log = (k, v) => { const el = document.createElement('u'); el.id = k; el.textContent = v; document.body.append(el); };
fetch('${base}/fetch').then(() => log('fetch', '通了'), () => log('fetch', '擋住'));
const img = new Image(); img.onload = () => log('img', '通了'); img.onerror = () => log('img', '擋住'); img.src = '${base}/img';
`) });
/** 圖動得了、程式連不出去。 */
async function works(page, hits, label) {
  for (const id of ['fetch', 'img']) assert.equal(await inside(page).locator(`#${id}`).textContent(), '擋住', `${label} ${id}`);
  await dragTo(page, 'a', 70);
  await sleep(200);
  assert.deepEqual(hits, [], label);
}
/** 把現在的數值拿去問老師。 */
async function asks(page) {
  await usable(page);
  await ask(page);
  await chip(page).waitFor();
  await page.locator('.wb-input input').fill('為什麼');
  await page.keyboard.press('Enter');
}
/** 送出去的事件：帶著調到的數值。 */
function assertAsked(dir, label) {
  const { type, text, target, values } = events(dir).findLast((e) => e.name === 'learner_said');
  assert.deepEqual([type, text, target.id], ['interactive', '為什麼', 'w'], label);
  assert.ok(Math.abs(values.a - 70) <= 3, `${label}：${JSON.stringify(values)}`);
}
async function openReview(file, { offline = false } = {}) {
  const context = await (await browser()).newContext({ locale: 'zh-TW', viewport: { width: 1440, height: 900 }, offline });
  const page = await context.newPage();
  const asked = [];
  page.on('request', (r) => asked.push(r.url()));
  await page.goto(`${pathToFileURL(file).href}?cps=1000&wcps=1000`);
  return { page, asked, close: () => context.close() };
}

contract('T12 上課頁的互動圖能操作、能拿去問老師，圖裡的程式連不到外面', () => outside((base, hits) => withHome({
  teacher: { turn: (call) => call.commands([board, sneaky(base), choices()]) },
}, async (home) => {
  const id = await home.start('季風');
  await home.whenStatus(id, 'ready');
  const page = await home.page(`/lessons/${id}`);
  await page.getByRole('button', { name: '繼續上課' }).click();
  await usable(page, 'w', 15_000);
  await works(page, hits, '上課頁');
  await asks(page);
  await until(() => events(home.lessonDir(id)).some((e) => e.type === 'interactive'), '問題送到了');
  assertAsked(home.lessonDir(id), '上課頁');
})));

test('T12 終端機白板頁與複習包的互動圖都能操作，連不到外面；白板頁能拿去問老師', () => outside(async (base, hits) => {
  const s = await liveSession({ width: 1440, noRough: true });
  try {
    s.turn([board, sneaky(base), choices()]);
    await usable(s.page);
    await works(s.page, hits, '白板頁');
    await asks(s.page);
    await until(() => events(s.dir).some((e) => e.type === 'interactive'), '問題送到了');
    assertAsked(s.dir, '白板頁');
    const { stdout } = s.h.run(['export', s.dir]);
    const review = await openReview(stdout.trim());
    await works(review.page, hits, '複習包');
    await review.close();
  } finally {
    await s.close();
  }
}));

test('T13 關掉網路打開複習包：播得完，沒有任何對外請求，白板上的中文是手寫字型', async () => {
  const s = await liveSession({ width: 1440 });
  try {
    s.turn([say('先看板書'), write('a', '<h3>季風</h3><p>風向會跟著季節換</p>', 'b', '白板'), choices()]);
    s.turn([say('再看一塊'), write('b', '<p>夏天從海上吹來</p>', 'b'), interactive('w', { board: 'b', title: undefined }), choices()]);
    s.h.run(['end', s.dir]);
    const { stdout } = s.h.run(['export', s.dir]);
    const review = await openReview(path.resolve(stdout.trim()), { offline: true });
    const { page } = review;
    await page.waitForSelector('body.is-ended', { timeout: 20_000 });
    const drawn = commands(s.dir).filter((c) => c.do === 'note' || c.do === 'show').map((c) => c.id);
    for (const id of drawn) assert.ok((await rect(page, `[data-id="${id}"]`)).bottom > 0, id);
    const fonts = await page.evaluate(async () => {
      await document.fonts.ready;
      const text = [...document.querySelectorAll('.wb-text, .wb-space-title')].map((el) => el.textContent).join('');
      const loaded = [...document.fonts].filter((f) => f.family.includes('Iansui') && f.status === 'loaded').length;
      const families = [...document.querySelectorAll('.wb-text')].map((el) => getComputedStyle(el).fontFamily.split(',')[0]);
      return { ready: document.fonts.check('30px Iansui', text), loaded, families };
    });
    assert.ok(fonts.ready && fonts.loaded > 0, JSON.stringify(fonts));
    assert.ok(fonts.families.every((f) => f.includes('Iansui')), JSON.stringify(fonts.families));
    assert.deepEqual(review.asked.filter((u) => !/^(file|data|blob|about):/.test(u)), []);
    await review.close();
  } finally {
    await s.close();
  }
});
