// 結構圖手繪化失敗：看得到原圖，圖下面有說明，課照樣上。
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { closeBrowser, liveSession, withoutRough } from '../../browser.mjs';
import { closeBrowser as closeHomeBrowser, withHome } from '../../home-helpers.mjs';
import { choices, say } from '../../helpers.mjs';
import { englishTeacher } from '../../english-helpers.mjs';
import { openReview } from '../board-helpers.mjs';

after(closeBrowser);
after(closeHomeBrowser);

const SKETCH = { do: 'show', id: 'd', as: 'sketch', board: 'b', title: '白板', caption: '一個圈',
  svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300"><circle id="own" cx="200" cy="90" r="30"/></svg>' };
const figure = (page) => page.locator('[data-id="d"]');
const said = (page) => figure(page).locator('.wb-figure-failed');

test('白板頁：原圖與說明都在，接著出選項；重新整理、複習包也一樣；沒失敗時不說', async () => {
  const s = await liveSession({ noRough: true });
  const shown = async (page, label) => {
    await said(page).waitFor();
    assert.deepEqual(await said(page).allInnerTexts(), ['手繪版沒畫成，先看原圖'], label);
    assert.ok(await figure(page).locator('#own').isVisible(), `${label}：看得到原圖`);
    assert.equal(await figure(page).locator('figcaption').innerText(), '一個圈', label);
  };
  try {
    s.turn([say('看圖'), SKETCH, choices()]);
    await s.page.waitForSelector('.wb-choice');
    await shown(s.page, '上課中');
    await s.page.reload();
    await shown(s.page, '重新整理');
    await openReview(s, async (page) => {
      await page.getByRole('button', { name: '全部顯示' }).click();
      await shown(page, '複習包');
    }, { noRough: true });
    await openReview(s, async (page) => {
      await page.getByRole('button', { name: '全部顯示' }).click();
      await figure(page).locator('svg.wb-rough').waitFor();
      assert.equal(await said(page).count(), 0);
    });
    assert.deepEqual(s.errors, []);
  } finally {
    await s.close();
  }
});

test('英文課用英文說', () => withHome({
  teacher: englishTeacher({ turn: (call) => call.commands([say('Look'), SKETCH, choices(['Go on', 'Again'])]) }),
}, async (home) => {
  const id = await home.start('Circles', { language: 'en' });
  await home.whenStatus(id, 'ready');
  const page = await home.page('/', { locale: 'en-US' });
  await withoutRough(page.context());
  await page.goto(new URL(`/lessons/${id}?cps=1000&wcps=1000`, home.base).href);
  await page.getByRole('button', { name: 'Continue class' }).click();
  await said(page).waitFor();
  assert.equal(await said(page).innerText(), 'The hand-drawn version didn’t work; here is the original');
}));
