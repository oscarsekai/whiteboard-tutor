// 課程頁換老師、老師出錯時的畫面：T19、T30、T46、T47、T50、T53、T98。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import { VALID_BLUEPRINT } from './helpers.mjs';
import { addModel, attach, closeBrowser, contract, fakeModel, gate, levelSlider, modelButton, modelMenu, modelRow, openSettings, pickModel, sees, sourceTab, until, withHome, withModel } from './home-helpers.mjs';

after(closeBrowser);

const item = (page, id) => page.locator(`[data-id="${id}"]`);
/** 選單已經開著，按設定鈕。 */
const openSettingsFromMenu = async (page) => {
  await modelMenu(page).getByRole('button', { name: /^老師設定/ }).click();
  await settings(page).waitFor();
  return settings(page);
};
const settings = (page) => page.getByRole('dialog', { name: '老師用什麼跑？', exact: true });
const resume = (page) => page.getByRole('button', { name: '繼續上課' }).click();
const choice = (page) => page.locator('.wb-choice').first();
const shows = (page, name) => modelButton(page).filter({ hasText: name }).waitFor();
const teachers = async (home) => (await home.api('GET', '/api/teachers')).json;

test('T19 完全沒有老師來源時按開始：說明原因並打開老師設定，輸入的主題還在；設定好就能開課', async () => {
  const service = await fakeModel();
  try {
    await withHome({ agents: [] }, async (home) => {
      const page = await home.page('/');
      const topic = page.getByLabel('想學什麼');
      await topic.fill('光的折射');
      await page.getByRole('radio', { name: '準備考試' }).click();
      await page.getByRole('button', { name: '開始上課' }).click();
      const dialog = settings(page);
      await dialog.waitFor();
      assert.match(await dialog.innerText(), /沒有可以用的 agent/);
      await page.getByRole('alert').filter({ hasText: '還沒有可以用的老師' }).waitFor({ state: 'attached' });
      await dialog.getByRole('button', { name: '模型 API' }).click();
      await dialog.getByLabel('哪一家').selectOption('compatible');
      await dialog.getByLabel('網址').fill(service.url);
      await dialog.getByLabel('模型').fill('local');
      await dialog.getByRole('button', { name: '用這個' }).click();
      await dialog.waitFor({ state: 'detached' });
      assert.equal(await topic.inputValue(), '光的折射');
      assert.equal(await page.getByRole('radio', { name: '準備考試' }).isChecked(), true);
      await until(async () => !(await page.getByRole('alert').count()), '原因收起來');
      await page.getByRole('button', { name: '開始上課' }).click();
      await page.waitForURL(/\/lessons\//);
    });
  } finally {
    await service.close();
  }
});

contract('T30 沒登入、額度用完、模型不能用：各說各的原因，直接打開老師設定；認不出來時顯示程式最後的訊息', () => withHome({}, async (home) => {
  for (const [message, reason, shown] of [
    ['Not logged in · Please run /login', /還沒登入/, false],
    ['Claude usage limit reached', /額度用完/, false],
    ['There is an issue with the selected model (x)', /模型現在不能用/, false],
    ['something odd happened', /出錯了[\s\S]*something odd happened/, true],
  ]) {
    home.teacher.handlers.plan = (call) => { call.stderr(message); call.exit(1); };
    const id = await home.start('光');
    const page = await home.page(`/lessons/${id}`);
    await page.getByRole('heading', { name: '這堂課沒準備好' }).waitFor();
    const text = await page.locator('main').innerText();
    assert.match(text, reason);
    assert.equal(text.includes(message), shown, message);
    await page.locator('main').getByRole('button', { name: '老師設定' }).click();
    await settings(page).waitFor();
    await page.context().close();
    home.contexts.pop();
  }
}));

test('T30b 模型 API 出錯：說 API key 不對而不是去終端機登入；認不出來的訊息裡沒有 key', async () => {
  const service = await fakeModel();
  try {
    await withHome({ agents: [] }, async (home) => {
      const mine = await addModel(home, service, { api: { provider: 'compatible', baseUrl: service.url, key: 'sk-secret-1234' } });
      await home.api('PUT', '/api/teachers/default', { id: mine.id });
      const id = await home.start('光');
      await home.whenStatus(id, 'ready');
      const page = await home.page(`/lessons/${id}`);
      await resume(page);
      await choice(page).waitFor();
      service.refuse = { status: 401, body: 'bad key sk-secret-1234' };
      await choice(page).click();
      const dock = page.locator('.wb-dock');
      await dock.getByRole('alert').filter({ hasText: 'API key 不對' }).waitFor();
      service.refuse = { status: 418, body: 'teapot sk-secret-1234' };
      await dock.getByRole('button', { name: '再試一次' }).click();
      await dock.getByText(/teapot \*\*\*/).waitFor();
      assert.doesNotMatch(await page.content(), /sk-secret-1234/);
      await dock.getByRole('button', { name: '老師設定' }).click();
      await settings(page).waitFor();
    });
  } finally {
    await service.close();
  }
});

contract('T46 在課程頁換老師：只換這一堂，板書都還在，下一回合由新的寫', () => withHome({ agents: ['claude', 'codex'] }, async (home) => {
  const id = await home.start('光');
  await home.whenStatus(id, 'ready');
  const page = await home.page(`/lessons/${id}`);
  await resume(page);
  await choice(page).waitFor();
  await shows(page, 'Big');
  await modelButton(page).click();
  assert.equal(await modelRow(page, 'Big').getAttribute('aria-pressed'), 'true', '在用的打勾');
  await sourceTab(page, /^Antigravity/).click();
  await modelMenu(page).getByText('Antigravity：這台電腦沒有安裝').waitFor();
  await pickModel(page, 'Codex', 'Code One');
  await levelSlider(page).fill('2');
  await shows(page, /Code One\s*高/);
  await page.keyboard.press('Escape');
  await until(async () => (await home.lesson(id)).teacher.effort === 'high', '換好了');
  await item(page, 't1').waitFor();
  await choice(page).click();
  await item(page, 't2').waitFor();
  assert.deepEqual(home.teacher.of('turn').map((c) => c.agent), ['claude', 'codex']);
  assert.ok(home.teacher.of('turn')[1].args.includes('code-one'));
  assert.equal((await teachers(home)).defaultId, 'claude');
  await page.reload();
  await shows(page, /Code One\s*高/);
}));

contract('T47 換成讀不到教材的來源：畫面列出哪些讀不到，再按一次才換；放不下的說明原因', () => withModel({}, async (home, service) => {
  sees(home, ['claude']);
  await addModel(home, service, { name: '看不到圖的' });
  await addModel(home, service, { name: '放不下的', maxChars: 1000 });
  const id = await home.start('光', { materialIds: [attach(home, { kind: 'images', name: '圖.png' }), attach(home, { kind: 'url', name: 'https://example.com/a', url: 'https://example.com/a' })] });
  await home.whenStatus(id, 'ready');
  const page = await home.page(`/lessons/${id}`);
  await shows(page, 'Big');
  await pickModel(page, '放不下的', 'local');
  await modelMenu(page).getByRole('alert').filter({ hasText: '超過這位老師能收的長度' }).waitFor();
  await shows(page, 'Big');
  await pickModel(page, '看不到圖的', 'local');
  const asks = page.getByRole('dialog', { name: '它讀不到這些教材' });
  await asks.waitFor();
  assert.match(await asks.innerText(), /圖\.png（看不懂圖）[\s\S]*example\.com\/a（打不開網頁）/);
  assert.equal((await home.lesson(id)).teacher.sourceId, 'claude');
  await asks.getByRole('button', { name: '還是要換' }).click();
  await asks.waitFor({ state: 'detached' });
  await shows(page, 'local');
  await until(async () => (await home.lesson(id)).teacher.name === '看不到圖的', '換好了');
}));

contract('T50 上到一半老師的程式更新了：回答之後白板顯示「檢查老師」，看不看得懂圖跟著更新', () => withHome({}, async (home) => {
  const id = await home.start('光');
  await home.whenStatus(id, 'ready');
  const page = await home.page(`/lessons/${id}`);
  assert.equal((await home.lesson(id)).teacher.images, false);
  await resume(page);
  await choice(page).waitFor();
  fs.appendFileSync(path.join(home.teacher.dir, 'claude.mjs'), '\n// 新版\n');
  sees(home, ['claude']);
  const [hold, answer] = [gate(), home.teacher.handlers.check];
  home.teacher.handlers.check = async (call) => { await hold.wait(); await answer(call); };
  await choice(page).click();
  await page.getByText('檢查老師…').waitFor();
  hold.open();
  await item(page, 't2').waitFor();
  assert.equal((await home.lesson(id)).teacher.images, true);
}));

contract('T53 打開上過的課，它的來源已經不能用：說明原因並請學習者選一個，選好後可以繼續', () => withModel({}, async (home, service) => {
  const mine = await addModel(home, service);
  await home.api('PUT', '/api/teachers/default', { id: mine.id });
  const id = await home.start('光');
  await home.whenStatus(id, 'ready');
  const page = await home.page(`/lessons/${id}`);
  await resume(page);
  await choice(page).waitFor();
  const other = await home.page(`/lessons/${id}`);
  await home.api('DELETE', `/api/teachers/${mine.id}`);
  const why = (p) => p.locator('.wb-dock').getByRole('alert').filter({ hasText: '已經從老師設定刪掉' });
  await why(page).waitFor(); // 開著的頁面不用重新整理
  await why(other).waitFor(); // 停在「繼續上課」時也看得到
  await choice(page).click();
  await page.getByText('這堂課的老師現在不能用，請先換一個').waitFor();
  await choice(page).waitFor();
  await page.locator('.wb-dock').getByRole('button', { name: '換老師', exact: true }).click();
  await modelMenu(page).waitFor();
  await pickModel(page, 'Claude Code', 'Big');
  await why(page).waitFor({ state: 'detached' });
  await why(other).waitFor({ state: 'detached' });
  await choice(page).click();
  await home.whenStatus(id, 'ready');
  await until(() => home.teacher.of('turn').length === 1, '由新的老師寫');
}));

contract('T98 備課失敗：從失敗畫面換一個來源再重試，備課成功；預設的不變', () => withHome({ agents: ['claude', 'codex'] }, async (home) => {
  home.teacher.handlers.plan = (call) => {
    if (call.agent === 'codex') return call.say(VALID_BLUEPRINT);
    call.stderr('usage limit reached');
    call.exit(1);
  };
  const page = await home.page(`/lessons/${await home.start('光')}`);
  await page.getByText('額度用完').waitFor();
  await page.locator('main').getByRole('button', { name: '換老師', exact: true }).click();
  await modelMenu(page).waitFor();
  await pickModel(page, 'Codex', 'Code One');
  await page.keyboard.press('Escape');
  await page.getByText('老師換好了').waitFor();
  assert.equal(await page.getByText('額度用完').count(), 0);
  await page.getByRole('button', { name: '再試一次' }).click();
  await item(page, 't1').waitFor();
  assert.equal((await teachers(home)).defaultId, 'claude');
}));

contract('T30c 從課程頁的選單打開老師設定：改的是新課要用的，這堂課不變；關掉後焦點回到按鈕；備課中不能換', () => withHome({}, async (home) => {
  const hold = gate();
  home.teacher.handlers.plan = async (call) => { await hold.wait(); call.say(VALID_BLUEPRINT); };
  const id = await home.start('光');
  const page = await home.page(`/lessons/${id}`);
  await page.getByText('寫教案').waitFor();
  assert.equal(await modelButton(page).count(), 0);
  hold.open();
  const dialog = await openSettings(page);
  await dialog.getByLabel('模型').fill('新模型');
  await dialog.getByRole('button', { name: '用這個' }).click();
  await dialog.waitFor({ state: 'detached' });
  assert.equal((await teachers(home)).sources[0].model, '新模型');
  assert.equal((await home.lesson(id)).teacher.model, '');
  await shows(page, 'Big');
  assert.ok(await modelButton(page).evaluate((e) => e === document.activeElement), '焦點回到按鈕');
}));

contract('T47g 看圖還在測時收起選單：重開看得到還在換，結果出來會說；正在填的老師設定不會被關掉', () => withHome({ agents: ['claude', 'codex'] }, async (home) => {
  sees(home, ['claude']);
  const id = await home.start('光', { materialIds: [attach(home, { kind: 'images', name: '圖.png' })] });
  await home.whenStatus(id, 'ready');
  let hold = gate();
  const answer = home.teacher.handlers.check;
  home.teacher.handlers.check = async (call) => { if (call.agent === 'codex') await hold.wait(); await answer(call); };
  const page = await home.page(`/lessons/${id}`);
  const checking = modelMenu(page).getByText('正在確認它看不看得懂課裡的圖片');
  const asks = page.getByRole('dialog', { name: '它讀不到這些教材' });
  await pickModel(page, 'Codex', '預設模型');
  await checking.waitFor();
  await page.keyboard.press('Escape');
  await modelMenu(page).waitFor({ state: 'detached' });
  await modelButton(page).click();
  await checking.waitFor(); // 重開看得出來還在換
  await page.keyboard.press('Escape');
  hold.open();
  await asks.getByText('圖.png（看不懂圖）').waitFor(); // 需要確認：自己打開來問
  await shows(page, 'Big');
  await asks.getByRole('button', { name: '不換' }).click();

  // 填到一半時才知道讀不到：先不打斷，關掉設定後再問
  hold = gate();
  await pickModel(page, 'Codex', 'Code One');
  let dialog = await openSettingsFromMenu(page);
  await dialog.getByLabel('模型').fill('填到一半');
  hold.open();
  await until(async () => (await teachers(home)).sources.every((s) => !s.testing), '測完了');
  await page.waitForTimeout(300);
  assert.equal(await asks.count(), 0);
  assert.equal(await dialog.getByLabel('模型').inputValue(), '填到一半');
  await page.keyboard.press('Escape');
  await asks.waitFor();
  await asks.getByRole('button', { name: '不換' }).click();

  // 沒換成的其他原因也一樣：關掉設定後看得到
  hold = gate();
  await page.route(`**/api/lessons/${encodeURIComponent(id)}`, async (route) => { if (route.request().method() !== 'PATCH') return route.continue(); await hold.wait(); await route.abort(); });
  await pickModel(page, 'Claude Code', 'Small');
  await openSettingsFromMenu(page);
  hold.open();
  await shows(page, 'Big');
  await page.keyboard.press('Escape');
  await modelMenu(page).getByRole('alert').filter({ hasText: '連不到白板家教' }).waitFor();
  await page.unrouteAll();

  // 換成了也一樣不打斷
  await pickModel(page, 'Claude Code', 'Big');
  await levelSlider(page).fill('1');
  await until(async () => (await home.lesson(id)).teacher.effort === 'low', '強度換成低'); // 這個強度的 Codex 還沒測過
  hold = gate();
  sees(home, ['claude', 'codex']);
  const seeing = home.teacher.handlers.check;
  home.teacher.handlers.check = async (call) => { if (call.agent === 'codex') await hold.wait(); await seeing(call); };
  await pickModel(page, 'Codex', 'Code One');
  dialog = await openSettingsFromMenu(page);
  await dialog.getByLabel('模型').fill('又填到一半');
  hold.open();
  await until(async () => (await home.lesson(id)).teacher.model === 'code-one', '換好了');
  assert.equal(await dialog.getByLabel('模型').inputValue(), '又填到一半');
}));
