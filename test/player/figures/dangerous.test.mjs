// T48：四種圖與板書裡夾帶程式、外部連結、事件屬性（繞過驗證直接寫進紀錄）→ 不執行、不連外，其他內容照樣顯示。
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { closeBrowser, liveSession } from '../../browser.mjs';
import { choices, write } from '../../helpers.mjs';
import { interactive, widgetHtml } from '../../interactive-helpers.mjs';

after(closeBrowser);

const OUT = 'http://evil.test';
const RUN = 'window.bad=1';
const BAD_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300" onload="${RUN}"><script>${RUN}</script>`
  + `<image href="${OUT}/a.png"/><foreignObject><img src="${OUT}/b.png" onerror="${RUN}"/></foreignObject>`
  + `<a href="javascript:${RUN}"><text x="20" y="40">連結</text></a><use href="${OUT}/c.svg#x"/>`
  + `<rect width="50" height="50" onclick="${RUN}" style="fill:url(${OUT}/d)"/><text x="20" y="90">留下來的字</text></svg>`;
const BAD_TEXT = `<img src="${OUT}/e.png" onerror="${RUN}">說明`;
const on = (id, more) => ({ do: 'show', id, board: 'b', title: '白板', caption: BAD_TEXT, ...more });

test('T48 四種圖與板書裡的程式、外部連結、事件屬性都不執行、不連外，其他內容照樣顯示', async () => {
  const s = await liveSession({ query: '?cps=1000' });
  const { page } = s;
  const asked = [];
  page.on('request', (r) => { if (r.url().startsWith(OUT)) asked.push(r.url()); });
  try {
    s.writeRaw([
      write('note', `<p onclick="${RUN}">板書<script>${RUN}</script><a href="javascript:${RUN}">連</a>${BAD_TEXT}</p>`, 'b', '白板'),
      on('sketch', { as: 'sketch', svg: BAD_SVG }),
      on('plot', { as: 'plot',
        plot: { xRange: [0, 1], yRange: [0, 1], xLabel: BAD_TEXT, curves: [{ expr: 'x', color: 'blue', label: BAD_SVG }] } }),
      on('picture', { as: 'picture', describe: BAD_TEXT }),
      // 互動圖壞掉時顯示的靜態圖
      { ...interactive('play', { html: widgetHtml("throw new Error('壞了');"), svg: BAD_SVG }), board: 'b', title: '白板', caption: BAD_TEXT },
      choices(),
    ]);
    await page.waitForSelector('.wb-choice', { timeout: 20_000 });
    await page.waitForSelector('.wb-item[data-id="play"] svg');
    const left = await page.evaluate(() => [...document.querySelectorAll('.wb-item')].map((el) => ({
      id: el.dataset.id, text: el.textContent,
      bad: [...el.querySelectorAll('*')].flatMap((x) => [
        ...(/^(script|image|foreignobject|img|a|iframe)$/i.test(x.localName) ? [x.localName] : []),
        ...[...x.attributes].filter((a) => /^on/i.test(a.name) || /javascript:|evil\.test/.test(a.value))
          .map((a) => `${x.localName} ${a.name}`),
      ]),
    })));
    assert.deepEqual(left.map((l) => [l.id, l.bad]), ['note', 'sketch', 'plot', 'picture', 'play'].map((id) => [id, []]));
    const text = Object.fromEntries(left.map((l) => [l.id, l.text]));
    assert.match(text.note, /板書/);
    for (const id of ['sketch', 'play']) assert.match(text[id], /留下來的字/, id);
    for (const id of ['sketch', 'plot', 'picture', 'play']) assert.ok(text[id].includes(BAD_TEXT), `${id} 的說明照字面顯示`);
    await page.evaluate(() => {
      for (const el of document.querySelectorAll('.wb-item *')) el.dispatchEvent(new MouseEvent('click', { cancelable: true }));
    });
    assert.equal(await page.evaluate(() => window.bad ?? null), null);
    assert.deepEqual(asked, []);
  } finally {
    await s.close();
  }
});
