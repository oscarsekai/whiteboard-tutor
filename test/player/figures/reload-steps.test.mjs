// 重新整理時，播放器把逐步講解的每一步直接套上去：圖是講完的樣子，跟存下來的一樣。
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { closeBrowser, liveSession } from '../../browser.mjs';
import { choices, say } from '../../helpers.mjs';

after(closeBrowser);

test('重新整理後結構圖每一層都在，老師寫在群組上的透明度也還在；全部顯示時還沒講到的那一層也出來', async () => {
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
    await page.reload();
    await page.waitForSelector('g[data-layer="乙"]');
    assert.deepEqual(await opacities(), ['1', '0.5']);
  } finally {
    await s.close();
  }
});
