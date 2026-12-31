// 上課頁送出失敗時說出原因。
import { after, test } from 'node:test';
import { closeBrowser, withHome } from '../home-helpers.mjs';
import { until } from '../fake-teacher.mjs';

after(closeBrowser);

// ---- Y3 ----
test('Y3 上課送出失敗：通行證失效、連不到時說出原因，字放回輸入框', () => withHome({}, async (home) => {
  const id = await home.start('季風');
  await home.whenStatus(id, 'ready');
  const page = await home.page(`/lessons/${id}`);
  await page.getByRole('button', { name: '繼續上課' }).click();
  await page.locator('.wb-choice').first().waitFor();
  const input = page.locator('.wb-input input');
  const fails = async (text) => {
    await input.fill('為什麼？');
    await input.press('Enter');
    await page.locator('.wb-status', { hasText: text }).waitFor();
    await until(async () => await input.inputValue() === '為什麼？', '字放回來');
  };
  const cookies = await page.context().cookies();
  await page.context().clearCookies();
  await fails('這個分頁的通行證失效了，請在終端機再執行一次 npm start');
  await page.context().addCookies(cookies);
  await home.run.stop();
  await fails('連不到白板家教，請確認終端機裡的程式還在跑');
}));
