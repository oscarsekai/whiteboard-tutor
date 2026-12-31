// 同一個瀏覽器對同一個網站最多 6 條連線：背景的上課分頁要放掉推送連線，切回來再接上。
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { closeBrowser, withHome } from '../home-helpers.mjs';
import { until } from '../fake-teacher.mjs';

after(closeBrowser);

/** 無頭瀏覽器的分頁永遠算看得見，所以由測試切換。 */
const show = (page, visible) => page.evaluate((state) => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
  document.dispatchEvent(new Event('visibilitychange'));
}, visible ? 'visible' : 'hidden');
const block = (page, id) => page.locator(`[data-id="${id}"]`);

test('開很多個上課分頁時網站照常能用', () => withHome({}, async (home) => {
  const id = await home.start('季風');
  await home.whenStatus(id, 'ready');
  const context = (await home.page(`/lessons/${id}`)).context();
  for (let i = 0; i < 7; i++) {
    for (const page of context.pages()) await show(page, false);
    const page = await context.newPage();
    await page.goto(new URL(`/lessons/${id}`, home.base).href, { timeout: 5000 });
    await page.getByRole('button', { name: '繼續上課' }).waitFor({ timeout: 5000 }).catch(() => assert.fail(`第 ${i + 2} 個分頁打不開`));
  }
}));

test('分頁在背景時老師寫了新的一回合：切回來看得到，內容不重複，也不顯示斷線', () => withHome({}, async (home) => {
  const id = await home.start('季風');
  await home.whenStatus(id, 'ready');
  const page = await home.page(`/lessons/${id}`);
  await page.getByRole('button', { name: '繼續上課' }).click();
  await page.locator('.wb-choice').first().waitFor();
  await show(page, false);
  await home.api('POST', `/api/lessons/${id}/events`, { kind: 'answer', turn: 1, optionIndex: 0 });
  await until(async () => (await home.lesson(id)).turns === 2, '第 2 回合');
  await home.whenStatus(id, 'ready');
  await page.waitForTimeout(500);
  assert.equal(await block(page, 't2').count(), 0, '背景時沒有連線');
  await show(page, true);
  await block(page, 't2').waitFor();
  assert.deepEqual([await block(page, 't1').count(), await block(page, 't2').count()], [1, 1]);
}));
