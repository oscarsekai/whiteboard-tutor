// 沒有老師可用、老師出錯時的畫面：T19、T30。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import { createCanvas } from '@napi-rs/canvas';
import { addModel, fakeModel } from '../../fake-model.mjs';
import { closeBrowser, contract, withHome } from '../../home-helpers.mjs';
import { until } from '../../helpers.mjs';
import { sees } from '../../fake-teacher.mjs';
import { modelMenu, pickModel } from '../../model-menu.mjs';
import { choice, resume, settings } from './change-teacher-helpers.mjs';

after(closeBrowser);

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

contract('看圖測試因為沒登入、額度用完而失敗：首頁開課、上課中附圖、換 AI 都說原因與怎麼做；英文畫面也是；處理好之後再附一次就收下', () =>
  withHome({ agents: ['claude', 'codex'] }, async (home) => {
    const png = { name: '圖.png', mimeType: 'image/png', buffer: createCanvas(20, 20).toBuffer('image/png') };
    const fails = (why) => { home.teacher.handlers.check = (call) => { call.stderr(why); call.exit(1); }; };
    const id = await home.start('光');
    await home.whenStatus(id, 'ready');
    // 程式更新了，之前測過的不算
    fs.appendFileSync(path.join(home.teacher.dir, 'claude.mjs'), '\n// 新版\n');

    for (const [locale, why, words] of [
      ['zh-TW', 'Not logged in', /還沒登入，或登入過期了。請在終端機登入後再試一次/],
      ['en-US', 'usage limit reached', /The account your teacher uses is out of quota/],
    ]) {
      fails(why);
      const page = await home.page('/', { locale });
      await page.locator('input[type=file]').setInputFiles(png);
      await page.locator('button[type=submit]:enabled').click();
      await page.getByRole('alert').filter({ hasText: words }).waitFor();
    }

    fails('Not logged in');
    const page = await home.page(`/lessons/${id}`);
    await resume(page);
    await choice(page).waitFor();
    await page.locator('input[type=file]').setInputFiles(png);
    await page.getByRole('alert').filter({ hasText: /「圖\.png」沒有匯入：.*請在終端機登入後再試一次。$/ }).waitFor();
    sees(home, ['claude', 'codex']);
    await page.locator('input[type=file]').setInputFiles(png);
    await until(async () => (await home.lesson(id)).materials.length === 1, '登入之後收下');
    await home.whenStatus(id, 'ready');

    fails('Not logged in');
    await pickModel(page, 'Codex', 'Code One');
    await modelMenu(page).getByRole('alert').filter({ hasText: /還沒登入，或登入過期了。.*請到老師設定按「測試」再換/ }).waitFor();
  }));
