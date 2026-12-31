// 老師寫的內容不能在網頁裡執行、不能連外：T100。
// 同一堂課放進首頁的白板頁、重新打開後的重播、終端機開的白板頁、單檔複習包，檢查的事都一樣。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { browser, closeBrowser } from '../browser.mjs';
import { choices, commands, jsonl, makeHome, newLesson, sendTurn, write } from '../helpers.mjs';
import { until } from '../fake-teacher.mjs';
import { closeBrowser as closeHomeBrowser, withHome } from '../home-helpers.mjs';
import { card, diagram, dragTo, inside, interactive } from '../interactive-helpers.mjs';
import { startServer } from '../server-helpers.mjs';
import { RTC_WAYS, outsideSite, attackHtml, TEXTS } from './page-limits-helpers.mjs';

after(() => Promise.all([closeBrowser(), closeHomeBrowser()]));
const WAYS = ['fetch', 'xhr', 'image', 'beacon', 'socket', 'eventsource', 'script', 'style', 'background', 'font', 'video', 'frame', 'form',
  ...RTC_WAYS];

const EVIL_BOARD = (out) => `<p onclick="window.evil='board'">安全的字<script>window.evil='script'</script>`
  + `<img src="${out}/board-image" onerror="window.evil='img'"><a href="${out}/link">連結</a></p>`;
const XHTML = 'xmlns="http://www.w3.org/1999/xhtml"';
const EVIL_SVG = (out) => [
  '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 400 300"',
  ' onload="window.evil=\'onload\'">',
  `<script>window.evil='svg'</script><style>@import url(${out}/svg-style);</style>\n`,
  `<image href="${out}/svg-image" xlink:href="${out}/svg-image" width="9" height="9"/><use href="${out}/svg-use#x"/>`,
  `<meta ${XHTML} http-equiv="refresh" content="0;url=${out}/svg-refresh"/>`,
  `<h:iframe xmlns:h="http://www.w3.org/1999/xhtml" src="${out}/svg-frame"/>`,
  `<foreignObject width="9" height="9"><img ${XHTML} src="${out}/svg-foreign" onerror="window.evil='foreign'"/></foreignObject>\n`,
  `<rect x="20" y="20" width="360" height="260" fill="url(${out}/svg-fill)" stroke="#2563A8" stroke-width="3"`,
  ' onmouseover="window.evil=\'hover\'"/></svg>',
].join('');
/** 通過檢查的一回合；互動圖照規則寫，只是偷偷連外。 */
const lesson = (site) =>
  [write('safe', `<p>${TEXTS.board}</p>`, TEXTS.space, 'Redis 架構'), write('evil', '<p>安全的字</p>'), diagram('pic'),
    interactive('w', { html: attackHtml(site) }), choices()];
/** 檢查擋下的板書與圖，繞過檢查直接寫進紀錄：網頁這一層要自己擋得住。 */
function poison(dir, out) {
  const all = commands(dir)
    .map((c) => (c.id === 'evil' ? { ...c, html: EVIL_BOARD(out) } : c.id === 'pic' ? { ...c, svg: EVIL_SVG(out) } : c));
  fs.writeFileSync(path.join(dir, 'commands.jsonl'), jsonl(all));
}

/** 這一頁：老師的內容沒有執行、沒有連外，互動圖照常能操作，數學式、手繪圖、字型不靠外部網站。 */
async function assertContained(page, site, label) {
  await page.locator(`${card('pic')} svg.wb-rough`).waitFor();
  await page.locator(`${card('safe')} .katex`).waitFor();
  const frame = inside(page);
  await frame.locator('#later').waitFor();
  // 這塊字可能捲到上方那排按鈕底下：跟人一樣把白板捲回來再點。鏡頭還在移動時量不準，所以點到為止
  const evil = page.locator(card('evil'));
  await until(async () => {
    if ((await evil.boundingBox()).y < 60) {
      await page.mouse.move(500, 300);
      await page.mouse.wheel(0, -120);
    }
    return evil.click({ timeout: 1000 }).then(() => true, () => false);
  }, '點得到那塊字');
  await page.locator(`${card('pic')} svg`).hover();
  await dragTo(page, 'a', 70);
  await frame.locator('#inline').click();
  for (const id of ['later', 'shadow', 'replaced']) await frame.locator(`#${id}`).click();
  assert.equal(await frame.locator('#bumps').textContent(), '1111111', `${label}：互動圖裡的按鈕照常`);
  await page.waitForTimeout(500); // 給連外的手法時間；成功的話對照組早就收到了
  assert.equal(await frame.locator('#leaks').textContent(), '', `${label}：互動圖讀不到外面`);
  assert.equal(await frame.locator('#written').count(), 1, `${label}：document.write 照常`);
  assert.match(await page.locator(card('evil')).innerText(), /安全的字/);
  assert.doesNotMatch(await page.locator(card('evil')).innerHTML(), /<script|<img|<a |onclick/i);
  assert.doesNotMatch(await page.locator(card('pic')).innerHTML(),
    /<script|<image|<meta|<h:|<foreignObject|onload|onmouseover|127\.0\.0\.1/i);
  await frame.locator('body').evaluate(async () => {
    const until = Date.now() + 5000;
    while (![...document.fonts].some((f) => /Iansui/.test(f.family) && f.status === 'loaded')) {
      if (Date.now() > until) throw new Error('互動圖沒有手寫字型');
      await new Promise((r) => setTimeout(r, 50));
    }
  });
  assert.ok(await page.evaluate(() => [...document.fonts].some((f) => /Iansui/.test(f.family) && f.status === 'loaded')), `${label}：手寫字型`);
  // 就算清理漏掉了，瀏覽器也不執行、不連外
  const ran = await page.evaluate(async (out) => {
    const box = document.createElement('div');
    box.innerHTML = '<img src="data:," onerror="window.evil=\'漏掉的事件\'">';
    const script = document.createElement('script');
    script.textContent = "window.evil='漏掉的腳本'";
    const image = new Image();
    image.src = `${out}/missed-image`;
    document.body.append(box, script, image);
    const connected = await fetch(`${out}/missed-fetch`).then(() => true, () => false);
    await new Promise((r) => setTimeout(r, 200));
    for (const el of [box, script, image]) el.remove();
    return { evil: window.evil ?? null, connected };
  }, site.url);
  assert.deepEqual(ran, { evil: null, connected: false }, `${label}：老師的腳本沒有執行`);
  assert.deepEqual(site.hits, [], `${label}：沒有連到外部`);
}
/** 記下這一頁送出的、不是給自己 server 的請求。 */
const watchRequests = (page) => {
  const outside = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (/^(http|ws)/.test(u.protocol) && u.origin !== new URL(page.url()).origin) outside.push(r.url());
  });
  return outside;
};

test('T100 對照組：沒有限制的網頁裡，每一種連外的手法都連得到', async () => {
  const site = await outsideSite();
  const page = await (await browser()).newPage();
  try {
    await page.goto(`${site.url}/control`);
    await page.waitForTimeout(1000);
    assert.deepEqual(WAYS.filter((w) => !site.hits.includes(`/${w}`)), []);
  } finally {
    await page.close();
    await site.close();
  }
});

test('T100 首頁的白板頁與重播：老師的腳本不執行、不連外，互動圖照常能操作', async () => {
  const site = await outsideSite();
  try {
    await withHome({ teacher: { turn: (call) => call.commands(lesson(site)) } }, async (home) => {
      const id = await home.start('連外的老師');
      await home.whenStatus(id, 'ready');
      poison(home.lessonDir(id), site.url);
      const page = await home.page(`/lessons/${id}`);
      const outside = watchRequests(page);
      await page.getByRole('button', { name: '繼續上課' }).click();
      await page.locator('.wb-choice').first().waitFor();
      await assertContained(page, site, '白板頁');
      await page.reload();
      await assertContained(page, site, '重新打開');
      await page.getByRole('button', { name: '從頭重播' }).click();
      await page.locator('.wb-root.is-ended').waitFor({ state: 'attached' });
      await assertContained(page, site, '從頭重播');
      assert.deepEqual(outside.filter((u) => !u.startsWith(site.url)), [], '函式庫與字型都由本機提供');
    });
  } finally {
    await site.close();
  }
});

test('T100 終端機開的白板頁與單檔複習包也一樣', async () => {
  const site = await outsideSite();
  const h = makeHome();
  const dir = newLesson(h);
  sendTurn(h, dir, lesson(site));
  poison(dir, site.url);
  const context = await (await browser()).newContext({ viewport: { width: 1440, height: 900 } });
  try {
    const s = await startServer(h, dir);
    try {
      const page = await context.newPage();
      await page.goto(`${s.url}?cps=1000&wcps=1000`);
      const outside = watchRequests(page);
      await page.locator('.wb-choice').first().waitFor();
      await assertContained(page, site, '終端機的白板頁');
      await page.reload();
      await assertContained(page, site, '終端機的重播');
      assert.deepEqual(outside.filter((u) => !u.startsWith(site.url)), [], '函式庫與字型都由本機提供');
    } finally {
      await s.stop();
    }
    const file = path.join(dir, 'review.html');
    const page = await context.newPage();
    await page.goto(`${pathToFileURL(file).href}?cps=1000&wcps=1000`);
    const outside = watchRequests(page);
    await page.waitForSelector('body.is-ended');
    await assertContained(page, site, '複習包');
    assert.deepEqual(outside.filter((u) => !u.startsWith(site.url)), [], '函式庫與字型都在檔案裡');
  } finally {
    await context.close();
    await site.close();
  }
});
