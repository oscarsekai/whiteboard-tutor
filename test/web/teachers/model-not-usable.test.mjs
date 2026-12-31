// 模型沒通過檢查、沒存成時的選單：設計 T60。
import assert from 'node:assert/strict';
import { after } from 'node:test';
import { sleep } from '../../helpers.mjs';
import { closeBrowser, contract, withHome } from '../../home-helpers.mjs';
import { gate, until } from '../../fake-teacher.mjs';
import { levelSlider, modelButton, modelMenu, modelRow, openSettings, pickModel, sourceTab } from '../../model-menu.mjs';
import { button, failing, gone, inClass, lessonModel, recordFailure, saved, savedAs, shows } from '../model-menu-helpers.mjs';

after(closeBrowser);

contract('設計 T60 沒通過只擋那一格強度：拉桿跳過它、寫出原因；每一格都沒過整個模型不能選；老師設定重測通過後可以選', () => withHome({}, async (home) => {
  const lesson = await home.start('季風');
  await home.whenStatus(lesson, 'ready');
  const check = failing(home, 'big', 'medium');
  await recordFailure(home, lesson, 'big', 'medium');
  await home.api('PUT', '/api/teachers/claude', { model: 'big', effort: 'low' });
  const page = await home.page();
  await shows(page, /Big\s*低/);
  await modelButton(page).click();
  await modelMenu(page).getByText('「中」不能選：沒通過「寫得出白板的格式」', { exact: true }).waitFor();
  await levelSlider(page).fill('2');
  assert.equal(await levelSlider(page).inputValue(), '1', '拉不過去');
  await levelSlider(page).press('ArrowRight');
  await savedAs(() => saved(home), ['claude', 'big', 'high']);

  failing(home, 'plain', '');
  await recordFailure(home, lesson, 'plain', '');
  await page.reload();
  await modelButton(page).click();
  const plain = modelRow(page, /^Plain/);
  await plain.waitFor();
  assert.ok(await plain.isDisabled());
  assert.match(await plain.innerText(), /測試沒通過：沒通過「寫得出白板的格式」$/);
  await page.keyboard.press('Escape');

  check.ok();
  delete home.teacher.handlers.check;
  const settings = await openSettings(page);
  await settings.getByLabel('模型').fill('plain');
  await settings.getByLabel('思考強度').selectOption('');
  await button(settings, '測試').click();
  await settings.getByText('測試通過').first().waitFor();
  await page.keyboard.press('Escape');
  await shows(page, 'Plain');
  await modelButton(page).click();
  await modelRow(page, 'Big').click();
  await savedAs(() => saved(home), ['claude', 'big', '']);
  await modelRow(page, 'Plain').click();
  await savedAs(() => saved(home), ['claude', 'plain', '']);
}));

contract('設計 T60 存檔失敗：按鈕變回上一次存成的並說明，選單收起了也會打開來說；首頁與上課頁都一樣', () => withHome({}, async (home) => {
  const { id, page: lesson } = await inClass(home);
  const page = await home.page();
  for (const [p, target] of [[page, '**/api/teachers/default'], [lesson, `**/api/lessons/${encodeURIComponent(id)}`]]) {
    await shows(p, 'Big');
    await pickModel(p, 'Claude Code', 'Small');
    await until(async () => (await (p === page ? saved(home) : lessonModel(home, id)))[1] === 'small', '先存成一次');
    const hold = gate();
    await p.route(target, async (route) => {
      if (route.request().method() === 'GET') return route.continue();
      await hold.wait();
      await route.abort();
    });
    await modelRow(p, 'Plain').click();
    await shows(p, 'Plain');
    await p.keyboard.press('Escape');
    await gone(modelMenu(p));
    hold.open();
    await modelMenu(p).getByRole('alert').filter({ hasText: '連不到白板家教' }).waitFor();
    await shows(p, 'Small');
    await p.unrouteAll();
    await modelRow(p, 'Plain').click();
    await until(async () => (await (p === page ? saved(home) : lessonModel(home, id)))[1] === 'plain', '再點一次就好');
    await gone(modelMenu(p).getByRole('alert'));
  }
}));

contract('設計 T60 換到另一家時沒存成：原本那一家照用，另一家的模型也沒有被改掉；再點一次兩樣一起存', () => withHome({ agents: ['claude', 'codex'] }, async (home) => {
  const page = await home.page();
  await shows(page, 'Big');
  await page.route('**/api/teachers/default', (route) => route.abort());
  await pickModel(page, 'Codex', 'Code One');
  await modelMenu(page).getByRole('alert').filter({ hasText: '連不到白板家教' }).waitFor();
  await shows(page, 'Big');
  assert.deepEqual(await saved(home), ['claude', '', '']);
  const codex = async () => (await home.api('GET', '/api/teachers')).json.sources.find((s) => s.id === 'codex').model;
  assert.equal(await codex(), '');
  await page.unrouteAll();
  await sourceTab(page, 'Codex').click();
  await modelRow(page, 'Code One').click();
  await savedAs(() => saved(home), ['codex', 'code-one', '']);
}));

contract('換模型還在存，就在老師設定按了別家的「用這個」：等前一個存好，最後用的是後按的那一家', () => withHome({ agents: ['claude', 'codex'] }, async (home) => {
  const page = await home.page();
  await shows(page, 'Big');
  const hold = gate();
  await page.route('**/api/teachers/default', async (route) => { await hold.wait(); await route.continue(); }, { times: 1 });
  await pickModel(page, 'Codex', 'Code One');
  await shows(page, 'Code One');
  await page.keyboard.press('Escape');
  const settings = await openSettings(page);
  await button(settings, '用這個').click();
  await sleep(500);
  hold.open();
  await gone(settings);
  await shows(page, 'Big');
  assert.deepEqual(await saved(home), ['claude', '', '']);
}));

contract('老師設定的測試還沒做完，就從選單換成別家：測完不會蓋掉後來選的', () => withHome({ agents: ['claude', 'codex'] }, async (home) => {
  const testing = gate();
  home.teacher.handlers.check = async (call) => {
    await testing.wait();
    return home.teacher.defaults.check(call);
  };
  const page = await home.page();
  await shows(page, 'Big');
  await button(await openSettings(page), '用這個').click();
  await until(() => home.teacher.of('check').length, '開始測了');
  await page.keyboard.press('Escape');
  await pickModel(page, 'Codex', 'Code One');
  await savedAs(() => saved(home), ['codex', 'code-one', '']);
  testing.open();
  await until(async () => (await home.api('GET', '/api/teachers')).json.sources.find((s) => s.id === 'claude').check?.ok, '測完了');
  await sleep(500); // 測完之後才會動到預設，等一下再看
  assert.deepEqual(await saved(home), ['codex', 'code-one', '']);
  await shows(page, 'Code One');
}));

contract('設計 T60 沒選過模型就檢查沒過：預設的那一項標出原因；空模型配某個強度沒過時，拉桿那一格也擋', () => withHome({}, async (home) => {
  home.teacher.handlers.check = (call) => (call.prompt.includes('格式測試') ? call.say('不照格式\n') : home.teacher.defaults.check(call));
  const lesson = await home.start('季風');
  await home.whenStatus(lesson, 'not_ready');
  const page = await home.page();
  await modelButton(page).click();
  const big = modelRow(page, /^Big/);
  await big.getByText('測試沒通過：沒通過「寫得出白板的格式」').waitFor();
  assert.equal(await big.getAttribute('aria-pressed'), 'true');

  assert.equal(
    (await home.api('PATCH', `/api/lessons/${lesson}`, { teacher: { sourceId: 'claude', model: '', effort: 'high' } })).status,
    200,
  );
  await home.api('POST', `/api/lessons/${lesson}/events`, { kind: 'retry' });
  await until(
    async () => (await home.api('GET', '/api/teachers')).json.sources[0].failed.some((f) => f.model === '' && f.effort === 'high'),
    '留下紀錄',
  );
  await page.reload();
  await modelButton(page).click();
  await modelMenu(page).getByText('「高」不能選：沒通過「寫得出白板的格式」', { exact: true }).waitFor();
  await levelSlider(page).fill('3');
  assert.equal(await levelSlider(page).inputValue(), '0', '拉不過去');
}));
