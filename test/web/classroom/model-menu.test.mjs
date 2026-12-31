// 上課頁的模型選單：設計 T13、T17、T69。
import assert from 'node:assert/strict';
import { after } from 'node:test';
import { attach, closeBrowser, contract, withHome } from '../../home-helpers.mjs';
import { gate, until } from '../../helpers.mjs';
import { sees } from '../../fake-teacher.mjs';
import { modelButton, modelMenu, modelRow, pickModel, shows } from '../../model-menu.mjs';
import { ALL, failing, inClass, lessonModel, saved, savedAs } from '../model-choice-helpers.mjs';
import { button, focused, gone } from '../locators.mjs';

after(closeBrowser);

contract(
  '設計 T13、T69 上課中連點三個模型：存下來的是最後一個，只有這堂課變；沒過就中斷並寫原因，換回去可以重試；下課後換的用在再繼續上',
  () =>
    withHome({ agents: ['claude', 'codex'] }, async (home) => {
      const other = await home.start('別的課');
      const { id, page } = await inClass(home);
      await shows(page, 'Big');
      await modelButton(page).click();
      await modelRow(page, 'Plain').waitFor();
      // 三次都在第一次存好之前點完
      const slow = gate();
      await page.route(`**/api/lessons/${encodeURIComponent(id)}`, async (route) => {
        if (route.request().method() === 'PATCH') await slow.wait();
        await route.continue();
      });
      for (const name of ['Small', 'Plain', 'Big']) {
        await modelRow(page, name).click();
        await shows(page, name);
      }
      await modelRow(page, 'Small').click();
      slow.open();
      await savedAs(() => lessonModel(home, id), ['claude', 'small', '']);
      await page.waitForTimeout(500);
      assert.deepEqual(await lessonModel(home, id), ['claude', 'small', '']);
      await shows(page, 'Small');
      assert.equal(await modelMenu(page).getByRole('alert').count(), 0);
      assert.deepEqual([await lessonModel(home, other), await saved(home)], [['claude', '', ''], ['claude', '', '']]);

      failing(home, 'plain', '');
      await modelRow(page, 'Plain').click();
      await page.keyboard.press('Escape');
      await page.locator('.wb-choice').first().click();
      const dock = page.locator('.wb-dock');
      await dock.getByRole('alert').filter({ hasText: '檢查老師時沒有通過' }).waitFor();
      assert.equal((await home.lesson(id)).status, 'interrupted');
      await pickModel(page, 'Claude Code', 'Small');
      await page.keyboard.press('Escape');
      await dock.getByText('老師換好了').waitFor();
      await button(dock, '再試一次').click();
      await page.locator('[data-id="t3"], [data-id="t2"]').first().waitFor();
      await home.whenStatus(id, 'ready');

      await button(page, '結束課程').click();
      await button(page, '再繼續上').waitFor();
      await pickModel(page, 'Codex', 'Code One');
      await savedAs(() => lessonModel(home, id), ['codex', 'code-one', '']);
      await page.keyboard.press('Escape');
      await button(page, '再繼續上').click();
      await page.getByPlaceholder('輸入訊息').fill('冬天呢？');
      await page.getByPlaceholder('輸入訊息').press('Enter');
      await until(() => home.teacher.of('turn').at(-1).agent === 'codex', '由新的寫');
    }));

contract('設計 T17 換成讀不到這堂教材的模型：選單收起、先說哪幾份讀不到，按鈕仍是原本的；不換、Esc、點外面都維持；確認才換', () => withHome({ agents: ['claude', 'agy'] }, async (home) => {
  sees(home, ['claude']);
  const picture = attach(home, { kind: 'images', name: '圖.png' });
  const link = attach(home, { kind: 'url', name: 'https://example.com/a', url: 'https://example.com/a' });
  const { id, page } = await inClass(home, '光', { materialIds: [picture, link] });
  const asks = page.getByRole('dialog', { name: '它讀不到這些教材' });
  for (const leave of [() => button(asks, '不換').click(), () => page.keyboard.press('Escape'), () => page.mouse.click(5, 895)]) {
    await shows(page, 'Big');
    await pickModel(page, 'Antigravity', 'Solo');
    await asks.waitFor();
    assert.equal(await modelMenu(page).count(), 0);
    assert.match(await asks.innerText(), /圖\.png（看不懂圖）[\s\S]*example\.com\/a（打不開網頁）/);
    await shows(page, 'Big');
    await leave();
    await gone(asks);
    assert.equal(await modelMenu(page).count(), 0);
    assert.deepEqual(await lessonModel(home, id), ['claude', '', '']);
  }
  await pickModel(page, 'Antigravity', 'Solo');
  await button(asks, '還是要換').click();
  await shows(page, 'Solo');
  await savedAs(() => lessonModel(home, id), ['agy', 'solo', '']);
}));

contract('上課頁側欄裡打開模型選單：1280、900、390 寬都整個看得到、按得到；手機收起側欄後焦點不會掉', () => withHome({ agents: ALL }, async (home) => {
  const id = await home.start('季風');
  await home.whenStatus(id, 'ready');
  for (const [width, height] of [[1280, 800], [900, 800], [390, 844]]) {
    const page = await home.page(`/lessons/${id}`, { width, height });
    await button(page, '繼續上課').click();
    await page.locator('.wb-choice').first().waitFor();
    if (width <= 640) await page.getByRole('button', { name: /^打開側欄/ }).click();
    await modelButton(page).click();
    await modelRow(page, 'Small').waitFor();
    const bad = await modelMenu(page).evaluate((menu) => [menu, ...menu.querySelectorAll('button, input')].filter((e) => {
      const r = e.getBoundingClientRect();
      const inScreen = r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
      const seen = [
        [r.left + 3, r.top + r.height / 2], [r.right - 3, r.top + r.height / 2], [r.left + r.width / 2, r.top + r.height / 2],
      ].every(([x, y]) => menu.contains(document.elementFromPoint(x, y)));
      return !inScreen || !seen;
    }).map((e) => e.outerHTML.slice(0, 90)));
    assert.deepEqual(bad, [], `${width} 寬`);
    await modelRow(page, 'Small').click();
    await shows(page, 'Small');
    await page.keyboard.press('Escape');
    await gone(modelMenu(page));
    assert.ok(await focused(modelButton(page)), `${width} 寬：焦點回到按鈕`);
    await home.api('PATCH', `/api/lessons/${id}`, { teacher: { sourceId: 'claude', model: '', effort: '' } });
  }
}));
