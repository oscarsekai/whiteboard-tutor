// 首頁的每一種回應都帶內容限制；互動圖自己跳走也連不到外面。
import assert from 'node:assert/strict';
import path from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { browser, closeBrowser } from '../browser.mjs';
import { choices, makeHome, newLesson, sendTurn, write } from '../helpers.mjs';
import { closeBrowser as closeHomeBrowser, raw, withHome } from '../home-helpers.mjs';
import { card, interactive, widgetHtml } from '../interactive-helpers.mjs';
import { startServer } from '../server-helpers.mjs';
import { outsideSite, TEXTS } from './page-limits-helpers.mjs';

after(() => Promise.all([closeBrowser(), closeHomeBrowser()]));

test('T100 互動圖自己跳到外部網站：連不到，換成靜態圖', async () => {
  const site = await outsideSite();
  const h = makeHome();
  const dir = newLesson(h);
  sendTurn(h, dir,
    [write('t', '<p>板書</p>', TEXTS.space, 'Redis 架構'),
      interactive('w', { html: widgetHtml(`setTimeout(() => { location.href = ${JSON.stringify(`${site.url}/away`)}; }, 300);`) }),
        choices()]);
  const s = await startServer(h, dir);
  const context = await (await browser()).newContext({ viewport: { width: 1440, height: 900 } });
  try {
    for (const [label, url] of [['白板頁', s.url], ['複習包', pathToFileURL(path.join(dir, 'review.html')).href]]) {
      if (label === '複習包') await s.stop();
      const page = await context.newPage();
      await page.goto(`${url}?cps=1000&wcps=1000`);
      await page.locator(`${card('w')} figcaption`, { hasText: '互動圖沒做成' }).waitFor();
      assert.deepEqual(site.hits, [], label);
    }
  } finally {
    await context.close();
    await s.stop();
    await site.close();
  }
});

test('T100 首頁的每一種回應都帶內容限制；隔離框有自己的一套，直接打開也碰不到首頁', () => withHome({}, async (home) => {
  const headers = { cookie: home.cookie() };
  const limits = async (target, h = headers) => (await raw(home.base, target, { headers: h })).headers['content-security-policy'] ?? '';
  for (const [target, h] of [['/'], ['/lessons/abc'], ['/api/lessons'], ['/api/none'], ['/', {}]]) {
    const got = await limits(target, h);
    assert.match(got, /default-src 'none'/, target);
    assert.match(got, /script-src 'self'(;|$)/, target);
    assert.match(got, /frame-ancestors 'none'/, target);
  }
  const frame = await limits('/frame');
  assert.match(frame, /sandbox allow-scripts(;|$)/);
  assert.match(frame, /default-src 'none'/);
  assert.match(frame, /script-src 'nonce-[0-9a-f]{32}'(;|$)/);
  assert.notEqual(frame, await limits('/frame'), '每次都換一個');
  assert.doesNotMatch(frame.replace("frame-ancestors 'self'", ''), /'self'|https?:|connect-src/, '框裡什麼都不能連');
  assert.equal((await raw(home.base, '/frame')).status, 401, '沒有鑰匙一樣進不來');
}));
