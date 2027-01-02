// 重新整理時，播放器把逐步講解的每一步直接套上去：圖是講完的樣子，跟存下來的一樣。
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { closeBrowser, liveSession } from '../../browser.mjs';
import { choices, say } from '../../helpers.mjs';
import { openReview } from '../board-helpers.mjs';

after(closeBrowser);

test('重新整理後結構圖每一層都在，老師寫在群組上的透明度也還在；被打斷時還沒講到的那一層也出來', async () => {
  const s = await liveSession({ query: '?cps=2', noRough: true });
  const { page } = s;
  const opacities = () => page.locator('.wb-item g[data-layer]').evaluateAll((list) => list.map((g) => getComputedStyle(g).opacity));
  try {
    s.turn([say('看圖'), {
      do: 'show', id: 'd', as: 'sketch', board: 'b', title: '白板', caption: '兩層',
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300"><g data-layer="甲"><rect width="50" height="50"/></g>'
        + '<g data-layer="乙" style="opacity:0.5"><circle cx="200" cy="90" r="30"/></g></svg>',
      walk: [{ layer: '甲', words: '先看甲這一塊，它在左上角' }, { layer: '乙', words: '再看乙' }],
    }, choices()]);
    await page.waitForFunction(() => document.querySelector('.wb-transcript').textContent.startsWith('先看甲'), null, { polling: 10 });
    assert.equal((await opacities())[1], '0', '還沒講到');
    await page.locator('.wb-input input').fill('等一下');
    await page.keyboard.press('Enter'); // 打斷：剩下的直接畫好
    await page.waitForFunction(() => getComputedStyle(document.querySelector('g[data-layer="乙"]')).opacity !== '0');
    assert.deepEqual(await opacities(), ['1', '0.5'], '被打斷');
    await page.reload();
    await page.waitForSelector('g[data-layer="乙"]');
    assert.deepEqual(await opacities(), ['1', '0.5']);
  } finally {
    await s.close();
  }
});

const FADED = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300" style="opacity:0.9">'
  + '<rect x="5" y="5" width="390" height="290" fill="none" stroke="#2A3140"/>'
  + '<g data-layer="甲" style="opacity:0.25"><rect x="20" y="20" width="50" height="50"/></g>'
  + '<g data-layer="乙" style="fill:#2563A8;opacity:0.5"><circle cx="200" cy="90" r="30"/></g>'
  + '<g data-layer="丙" opacity="0.75"><circle cx="300" cy="90" r="30"/></g></svg>';
const faded = (id, walk) =>
  ({ do: 'show', id, as: 'sketch', board: 'b', title: '白板', caption: '三層', svg: FADED, ...(walk ? { walk } : {}) });
/** 整張圖與每一層現在的透明度，照畫面上算出來的。 */
const seen = (page, id) => page.locator(`[data-id="${id}"] svg[viewBox="0 0 400 300"]`).evaluate((svg) =>
  [svg, ...svg.querySelectorAll('g[data-layer]')].map((el) => getComputedStyle(el).opacity));
const KEPT = ['0.9', '0.25', '0.5', '0.75'];

for (const [name, leave] of [
  ['照順序播完', (page) => page.waitForSelector('.wb-choice')],
  ['講到一半被打斷', async (page) => {
    await page.locator('.wb-input input').fill('等一下');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => !document.querySelector('[data-id="walked"] .wb-pen, [data-id="walked"] g[style*="opacity: 0;"]'));
  }],
]) {
  test(`老師寫在群組與整張圖上的透明度，${name}、重新整理、複習包裡都一樣；有沒有逐步講解都是`, async () => {
    const s = await liveSession({ query: '?cps=30', noRough: true });
    const { page } = s;
    try {
      s.turn([faded('plain'), faded('walked', [{ layer: '乙', words: '先看乙' }, { layer: '丙', words: '再看丙這一塊' }]), choices()]);
      await page.waitForFunction(() => document.querySelector('.wb-transcript').textContent.startsWith('先看乙'), null, { polling: 10 });
      assert.deepEqual(await seen(page, 'plain'), KEPT, '直接畫的那張');
      assert.equal((await seen(page, 'walked'))[3], '0', '還沒講到');
      await leave(page);
      assert.deepEqual(await seen(page, 'walked'), KEPT, name);
      await page.reload();
      await page.waitForSelector('[data-id="walked"] svg');
      for (const id of ['plain', 'walked']) assert.deepEqual(await seen(page, id), KEPT, `重新整理：${id}`);
      await openReview(s, async (review) => {
        await review.getByRole('button', { name: '全部顯示' }).click();
        await review.waitForSelector('[data-id="walked"] svg');
        for (const id of ['plain', 'walked']) assert.deepEqual(await seen(review, id), KEPT, `複習包：${id}`);
      }, { noRough: true });
    } finally {
      await s.close();
    }
  });
}

test('手繪版：老師寫在群組上的透明度留在線條的顏色裡，播完跟重新整理之後一樣', async () => {
  const s = await liveSession({ query: '?cps=30' });
  const { page } = s;
  const drawn = () => page.locator('[data-id="walked"] svg.wb-rough g[data-layer]').evaluateAll((list) => list.map((g) => [
    getComputedStyle(g).opacity,
    [...g.querySelectorAll('path')].map((p) => [p.getAttribute('fill'), p.getAttribute('stroke')].join()).join(' '),
  ]));
  try {
    s.turn([faded('walked', [{ layer: '乙', words: '先看乙' }, { layer: '丙', words: '再看丙這一塊' }]), choices()]);
    await page.waitForSelector('.wb-choice');
    const live = await drawn();
    assert.deepEqual(live.map(([opacity]) => opacity), ['1', '1', '1']);
    assert.match(live[1][1], /rgba\(37, 99, 168, 0\.5\)/);
    await page.reload();
    await page.waitForSelector('[data-id="walked"] svg.wb-rough');
    assert.deepEqual(await drawn(), live);
  } finally {
    await s.close();
  }
});
