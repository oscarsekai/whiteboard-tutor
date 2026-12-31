// 首頁的模型選單：設計 T9–T12、T14–T16。
import assert from 'node:assert/strict';
import { after } from 'node:test';
import { sleep } from '../../helpers.mjs';
import { closeBrowser, contract, withHome } from '../../home-helpers.mjs';
import { gate, until } from '../../fake-teacher.mjs';
import { levelSlider, modelButton, modelMenu, modelRow, openSettings, pickModel, sourceTab } from '../../model-menu.mjs';
import { ALL, button, failing, focused, gone, lessonModel, recordFailure, saved, savedAs, shows } from '../model-menu-helpers.mjs';

after(closeBrowser);
const search = (page) => modelMenu(page).getByRole('textbox', { name: '搜尋所有模型' });
const rows = (page) =>
  modelMenu(page)
    .locator('[data-row]')
    .evaluateAll((els) => els.map((e) => e.querySelector('span').firstChild.textContent));

contract(
  '設計 T9、T10、T16 按模型名稱在旁邊彈出、後面不變暗；點了就換、選單留著；Esc、點外面收起，焦點回到按鈕；只有設定鈕打開老師設定',
  () =>
    withHome({ agents: ['claude', 'codex'] }, async (home) => {
      const page = await home.page();
      await shows(page, 'Big');
      await modelButton(page).click();
      const [menu, at] = [await modelMenu(page).boundingBox(), await modelButton(page).boundingBox()];
      const gap = Math.min(Math.abs(menu.y + menu.height - at.y), Math.abs(menu.y - at.y - at.height));
      assert.ok(gap <= 12, `貼著按鈕：${JSON.stringify({ menu, at })}`);
      assert.equal(await page.locator('dialog[open]').count(), 0, '不是蓋住整頁的對話框');
      assert.ok(await focused(search(page)), '可以直接打字');
      await page.keyboard.press('Escape');
      await gone(modelMenu(page));
      assert.ok(await focused(modelButton(page)));
      await modelButton(page).click();
      await page.mouse.click(5, 895);
      await gone(modelMenu(page));
      await until(() => focused(modelButton(page)), '點外面之後焦點回到按鈕');

      await modelButton(page).click();
      await modelRow(page, 'Small').click();
      await shows(page, 'Small');
      assert.ok(await modelMenu(page).isVisible(), '選單還開著');
      assert.equal(await modelRow(page, 'Small').getAttribute('aria-pressed'), 'true');
      await sourceTab(page, /^Antigravity/).click();
      assert.match(await sourceTab(page, /^Antigravity/).innerText(), /沒有安裝/);
      assert.deepEqual(await rows(page), []);
      assert.equal(await page.locator('dialog[open]').count(), 0);
      await savedAs(() => saved(home), ['claude', 'small', '']);
      await page.reload();
      await shows(page, 'Small');
      await openSettings(page);
      await gone(modelMenu(page));
      await page.keyboard.press('Escape');
      const id = await home.start('季風');
      await home.whenStatus(id, 'ready');
      assert.deepEqual(await lessonModel(home, id), ['claude', 'small', '']);
    }));

contract('設計 T10 點了模型馬上開課：還沒存好也會等它，新課用剛選的', () => withHome({}, async (home) => {
  const page = await home.page();
  await shows(page, 'Big');
  await page.getByLabel('想學什麼').fill('光');
  await page.route('**/api/teachers/default', async (route) => { await sleep(600); await route.continue(); });
  await pickModel(page, 'Claude Code', 'Small');
  await button(page, '開始上課').click(); // 點外面，選單也跟著收起
  await page.waitForURL(/\/lessons\//);
  assert.deepEqual(await lessonModel(home, decodeURIComponent(new URL(page.url()).pathname.split('/').at(-1))), ['claude', 'small', '']);
}));

contract('設計 T10、T60 點了模型馬上開課、模型卻沒存成：不開課、說明原因，主題還在；再按一次用原本的開', () => withHome({}, async (home) => {
  const page = await home.page();
  await shows(page, 'Big');
  await page.getByLabel('想學什麼').fill('光');
  await page.route('**/api/teachers/default', async (route) => { await sleep(600); await route.abort(); });
  await pickModel(page, 'Claude Code', 'Small');
  await button(page, '開始上課').click();
  await modelMenu(page).getByRole('alert').filter({ hasText: '連不到白板家教' }).waitFor();
  await page.getByRole('alert').filter({ hasText: '剛才選的模型沒有存成，所以還沒開課' }).waitFor();
  assert.deepEqual((await home.api('GET', '/api/lessons')).json.lessons, []);
  assert.equal(await page.getByLabel('想學什麼').inputValue(), '光');
  await shows(page, 'Big');
  await page.keyboard.press('Escape');
  await button(page, '開始上課').click();
  await page.waitForURL(/\/lessons\//);
}));

contract('設計 T11 搜尋：列出各家符合的，沒安裝的不列；Enter 選第一個能選的，跳過測過沒通過的；選字中的 Enter 不算', () => withHome({ agents: ['claude', 'codex'] }, async (home) => {
  const lesson = await home.start('季風');
  await home.whenStatus(lesson, 'ready');
  failing(home, 'plain', '');
  await recordFailure(home, lesson, 'plain', '');
  const page = await home.page();
  await shows(page, 'Big');
  await modelButton(page).click();
  await sourceTab(page, 'Codex').click();
  await modelRow(page, 'Code One').waitFor();
  await search(page).fill('e');
  assert.deepEqual(await rows(page), ['Big', 'Small', 'Plain', '預設模型', 'Code One'], '兩家的都有（家名也算）');
  await search(page).fill('PLAIN');
  assert.deepEqual(await rows(page), ['Plain']);
  assert.ok(await modelRow(page, /^Plain/).isDisabled());
  await search(page).press('Enter');
  await search(page).fill('antigravity');
  await modelMenu(page).getByText('找不到符合的模型').waitFor();
  await search(page).fill('one');
  await search(page).dispatchEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true });
  await shows(page, 'Big');
  await search(page).press('Enter');
  await shows(page, 'Code One');
  await savedAs(() => saved(home), ['codex', 'code-one', '']);
  // 第一個不能選時跳到下一個：搜 la 有 Plain（沒通過）和 Claude Code 的其他模型
  await search(page).fill('pla');
  await search(page).press('Enter');
  await page.waitForTimeout(200);
  assert.deepEqual(await saved(home), ['codex', 'code-one', ''], '只有不能選的就不動');
  await search(page).fill('claude');
  await search(page).press('Enter');
  await savedAs(() => saved(home), ['claude', 'big', '']);
}));

contract('設計 T12 點模型後馬上拉強度：套在剛點的模型上；換到不支援的模型變成不指定；收起選單前拉的也算數', () => withHome({ agents: ALL }, async (home) => {
  const page = await home.page();
  await shows(page, 'Big');
  await modelButton(page).click();
  await sourceTab(page, 'Codex').click();
  await modelRow(page, 'Code One').click();
  await levelSlider(page).fill('2');
  await shows(page, /Code One\s*高/);
  await savedAs(() => saved(home), ['codex', 'code-one', 'high']);
  await pickModel(page, 'Claude Code', 'Big');
  await savedAs(() => saved(home), ['claude', 'big', 'high']); // 支援的照原本的強度
  await modelRow(page, 'Small').click();
  await savedAs(() => saved(home), ['claude', 'small', '']);
  await until(async () => await levelSlider(page).inputValue() === '0', '拉桿回到第一格');
  assert.equal(await levelSlider(page).getAttribute('aria-valuetext'), '不指定');
  await levelSlider(page).fill('1');
  await page.keyboard.press('Escape');
  await savedAs(() => saved(home), ['claude', 'small', 'low']);
  await modelButton(page).click();
  await modelRow(page, 'Plain').click();
  await savedAs(() => saved(home), ['claude', 'plain', '']);
  await gone(levelSlider(page)); // 沒有強度可以選就沒有拉桿
}));

contract('設計 T14 清單問不到：仍列出預設模型和現在用的，並說明；沒有拉桿、強度沿用；照常開課；下次打開再問', () => withHome({}, async (home) => {
  await home.api('PUT', '/api/teachers/claude', { model: 'mine', effort: 'high' });
  home.teacher.handlers.models = (call) => call.print('看不懂的東西\n');
  const page = await home.page();
  await shows(page, 'mine');
  await modelButton(page).click();
  await modelMenu(page).getByText('讀不到 Claude Code 的模型清單').waitFor();
  assert.deepEqual(await rows(page), ['預設模型', 'mine']);
  assert.equal(await levelSlider(page).count(), 0);
  await modelRow(page, '預設模型').click();
  await savedAs(() => saved(home), ['claude', '', 'high']);
  await page.keyboard.press('Escape');
  await page.getByLabel('想學什麼').fill('光');
  await button(page, '開始上課').click();
  await page.waitForURL(/\/lessons\//);
  // 同一頁收起再打開就再問一次；上課頁也一樣。看到的說明是上次留下的，要等這次也問完才收起
  await Promise.all([page.waitForResponse((r) => r.url().endsWith('/models')), modelButton(page).click()]);
  await modelMenu(page).getByText('讀不到 Claude Code 的模型清單').waitFor();
  await page.keyboard.press('Escape');
  await gone(modelMenu(page));
  delete home.teacher.handlers.models;
  await modelButton(page).click();
  await modelRow(page, 'Small').waitFor();
  const again = await home.page();
  await modelButton(again).click();
  await modelRow(again, 'Small').waitFor();
}));

contract('設計 T15 換成沒測過的模型後開課：備課畫面先出現「檢查老師」；沒過就停下、說明原因', () => {
  const hold = gate();
  return withHome({}, async (home) => {
    home.teacher.handlers.check = async (call) => { await hold.wait(); call.say('不照格式\n'); };
    const page = await home.page();
    await shows(page, 'Big');
    await pickModel(page, 'Claude Code', 'Small');
    assert.equal(home.teacher.of('check').length, 0, '不當場測');
    await page.keyboard.press('Escape');
    await page.getByLabel('想學什麼').fill('光');
    await button(page, '開始上課').click();
    await page.locator('li[aria-current="step"]', { hasText: '檢查老師' }).waitFor();
    hold.open();
    await page.getByRole('heading', { name: '這堂課沒準備好' }).waitFor();
    await page.getByRole('alert').filter({ hasText: '檢查老師時沒有通過' }).waitFor();
    await page.getByText('沒通過「寫得出白板的格式」').waitFor();
  });
});
