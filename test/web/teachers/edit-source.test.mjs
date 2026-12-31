// 老師設定：填自己的指令與模型 API、改設定：T42、T44、T45、T48、T49。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import { closeBrowser, contract, fakeComputer, withHome } from '../../home-helpers.mjs';
import { fakeModel } from '../../fake-model.mjs';
import { openSettings, shows } from '../../model-menu.mjs';
import { recordingTeacher } from '../../fake-teacher.mjs';
import { until } from '../../helpers.mjs';
import { item, teachers } from './settings-helpers.mjs';

after(closeBrowser);

contract('T44、T45 填自己的指令：參數一行一個、原樣傳過去；存好後畫面拿不到參數，留空沿用、勾選才清除；不能開放的資料夾說明原因', async () => {
  const pc = fakeComputer();
  const open = path.dirname(pc.plant('開放/readme.txt'));
  const log = path.join(open, 'args.txt');
  const program = pc.plant('bin/teacher.sh', recordingTeacher(log));
  fs.chmodSync(program, 0o755);
  const got = () => fs.readFileSync(log, 'utf8');
  await withHome({ h: pc.h, agents: ['claude'] }, async (home) => {
    const page = await home.page('/');
    let dialog = await openSettings(page);
    await dialog.getByRole('button', { name: '自己填指令' }).click();
    assert.ok(await dialog.getByRole('button', { name: '用這個' }).isDisabled(), '還沒填程式');
    await dialog.getByLabel('名字').fill('我的老師');
    await dialog.getByLabel('程式', { exact: true }).fill(program);
    await dialog.getByLabel('參數').fill('--name=有 空白\n"引號"; touch pwned\n--secret-token');
    await dialog.getByLabel('開放的資料夾').fill(`${open}\n${pc.user}`);
    await dialog.getByRole('button', { name: '用這個' }).click();
    await dialog.getByRole('alert').filter({ hasText: `${pc.user}：不能開放家目錄` }).waitFor();
    assert.equal((await teachers(home)).sources.length, 3, '沒有存下來');
    assert.equal(await dialog.getByLabel('程式', { exact: true }).inputValue(), program, '填的還在');

    await dialog.getByLabel('開放的資料夾').fill(open);
    await dialog.getByRole('button', { name: '用這個' }).click();
    await dialog.waitFor({ state: 'detached' });
    await shows(page, '我的老師');
    assert.equal(got(), '[--name=有 空白]\n["引號"; touch pwned]\n[--secret-token]\n');

    dialog = await openSettings(page);
    assert.match(await dialog.getByLabel('程式', { exact: true }).getAttribute('placeholder'), /teacher\.sh/);
    assert.doesNotMatch(await page.content(), /secret-token/);
    assert.equal(await dialog.getByLabel('開放的資料夾').inputValue(), open);
    await dialog.getByLabel('名字').fill('換個名字');
    await dialog.getByRole('button', { name: '測試', exact: true }).click();
    await dialog.getByRole('button', { name: /^換個名字/ }).waitFor();
    await dialog.getByRole('button', { name: '重新測試' }).waitFor();
    assert.match(got(), /secret-token/, '留空就沿用');
    await dialog.getByLabel('清除已存的參數').check();
    await dialog.getByRole('button', { name: '測試', exact: true }).click();
    await dialog.getByRole('button', { name: '重新測試' }).waitFor();
    assert.equal(got(), '');
    assert.equal((await teachers(home)).sources.length, 4, '是改同一個，沒有多新增');

    await dialog.getByRole('button', { name: '刪除' }).click();
    await dialog.getByRole('button', { name: '確定刪除' }).click();
    await until(async () => (await teachers(home)).sources.length === 3, '刪掉了');
    await page.keyboard.press('Escape');
    await shows(page, 'Big');
  });
});

test('T48 填相容 OpenAI 的本機網址、key 留空：測試通過，直接從首頁開課', async () => {
  const model = await fakeModel();
  try {
    await withHome({ agents: [] }, async (home) => {
      const page = await home.page('/');
      const dialog = await openSettings(page);
      await dialog.getByRole('button', { name: '模型 API' }).click();
      await dialog.getByLabel('哪一家').selectOption('compatible');
      await dialog.getByLabel('網址').fill(model.url);
      assert.ok(await dialog.getByRole('button', { name: '測試', exact: true }).isDisabled(), '還沒填模型');
      await dialog.getByLabel('模型').fill('llama-test');
      await dialog.getByRole('button', { name: '測試', exact: true }).click();
      await dialog.getByRole('button', { name: '重新測試' }).waitFor();
      assert.match(await item(dialog, '寫得出白板的格式').innerText(), /：通過/);
      assert.equal((await teachers(home)).defaultId, null, '只測試不會換過去');
      await dialog.getByRole('button', { name: '用這個' }).click();
      await dialog.waitFor({ state: 'detached' });
      await page.getByLabel('想學什麼').fill('光');
      await page.getByRole('button', { name: '開始上課' }).click();
      await page.waitForURL(/\/lessons\//);
      await home.whenStatus(page.url().split('/lessons/')[1].split('?')[0], 'ready');
      assert.ok(model.models.includes('llama-test'));
    });
  } finally {
    await model.close();
  }
});

test('T42b 換了服務或網址要重新填 key；存好的 key 不會出現在畫面', async () => {
  const model = await fakeModel();
  try {
    await withHome({ agents: [] }, async (home) => {
      const page = await home.page('/');
      const dialog = await openSettings(page);
      await dialog.getByRole('button', { name: '模型 API' }).click();
      await dialog.getByLabel('哪一家').selectOption('compatible');
      await dialog.getByLabel('網址').fill(model.url);
      await dialog.getByLabel('模型').fill('m');
      await dialog.getByLabel('API key').fill('sk-page-secret');
      await dialog.getByRole('button', { name: '測試', exact: true }).click();
      await dialog.getByRole('button', { name: '重新測試' }).waitFor();
      assert.equal(await dialog.getByLabel('API key', { exact: true }).inputValue(), '');
      assert.match(await dialog.getByLabel('API key', { exact: true }).getAttribute('placeholder'), /已設定/);
      assert.ok(model.headers.every((h) => h.authorization === 'Bearer sk-page-secret'));
      await dialog.getByLabel('網址').fill(`${model.url}/new`);
      assert.match(await dialog.innerText(), /重新填 key/);
      assert.ok(await dialog.getByRole('button', { name: '測試', exact: true }).isDisabled());
      await dialog.getByLabel('網址').fill(model.url);
      await dialog.getByLabel('清除已存的 key').check();
      await dialog.getByRole('button', { name: '測試', exact: true }).click();
      await dialog.getByRole('button', { name: '重新測試' }).waitFor();
      assert.equal(model.headers.at(-1).authorization, undefined);
    });
  } finally {
    await model.close();
  }
});

contract('T49 改使用中的來源：測試沒通過就不存，新課照舊用原本的設定；填的還在，改對了才存', () => withHome({}, async (home) => {
  assert.equal((await home.api('POST', '/api/teachers/claude/test', {})).json.check.ok, true);
  home.teacher.handlers.check = (call) => {
    if (!call.args.includes('壞模型')) return home.teacher.defaults.check(call);
    call.stderr('model 壞模型 not found');
    call.exit(1);
  };
  const page = await home.page('/');
  const dialog = await openSettings(page);
  await dialog.getByLabel('模型').fill('壞模型');
  await dialog.getByRole('button', { name: '用這個' }).click();
  await dialog.getByRole('alert').filter({ hasText: '測試沒通過' }).waitFor();
  assert.match(await dialog.innerText(), /設定沒有存[\s\S]*這個模型不能用/);
  assert.equal(await dialog.getByLabel('模型').inputValue(), '壞模型');
  const claude = (await teachers(home)).sources[0];
  assert.deepEqual([claude.model, claude.check?.ok], ['', true]);
  await home.whenStatus(await home.start('光'), 'ready');
  assert.ok(!home.teacher.of('plan')[0].args.includes('壞模型'));
  await dialog.getByLabel('模型').fill('好模型');
  await dialog.getByRole('button', { name: '用這個' }).click();
  await dialog.waitFor({ state: 'detached' });
  assert.equal((await teachers(home)).sources[0].model, '好模型');
}));

test('T48b 模型 API 還差什麼會說明；最多能收的字數會存下來；勾過清除 key 再換別家，新填的 key 不會被丟掉', () =>
  withHome({ agents: [], env: { WHITEBOARD_TUTOR_ANTHROPIC_URL: 'http://127.0.0.1:9' } }, async (home) => {
    const mine = (
      await home.api('POST', '/api/teachers', {
        kind: 'api',
        name: '我的',
        model: 'm',
        api: { provider: 'compatible', baseUrl: 'http://127.0.0.1:9/v1', key: 'sk-old-key' },
      })
    ).json;
    const page = await home.page('/');
    const dialog = await openSettings(page);
    await dialog.getByRole('button', { name: '模型 API' }).click();
    const run = dialog.getByRole('button', { name: '測試', exact: true });
    await dialog.getByLabel('清除已存的 key').check();
    await dialog.getByLabel('哪一家').selectOption('anthropic');
    assert.ok(await run.isDisabled());
    assert.match(await dialog.innerText(), /請重新填 key/);
    await dialog.getByLabel('API key', { exact: true }).fill('sk-new-key');
    for (const [chars, ok] of [['999', false], ['12.5', false], ['很多', false], ['2000001', false], ['50000', true]]) {
      await dialog.getByLabel('最多能收幾個字').fill(chars);
      assert.equal(await run.isEnabled(), ok, chars);
    }
    await run.click();
    await dialog.getByRole('button', { name: '重新測試' }).waitFor();
    const saved = (await teachers(home)).sources.find((s) => s.id === mine.id);
    assert.deepEqual([saved.api.provider, saved.api.hasKey, saved.maxChars, saved.usableChars], ['anthropic', true, 50_000, 50_000]);

    await dialog.getByRole('button', { name: '＋ 新增一個' }).click();
    await dialog.getByLabel('模型').fill('m');
    assert.match(await dialog.innerText(), /請填 API key/);
    await dialog.getByLabel('哪一家').selectOption('compatible');
    await dialog.getByLabel('網址').fill('http://me:secret@127.0.0.1:9/v1');
    assert.match(await dialog.innerText(), /不含帳號密碼/);
  }));

contract('T49e 使用中的來源沒改設定、重測沒通過：只說沒通過，不說設定沒有存', () => withHome({
  teacher: {
    check: (call) => {
      call.stderr('Not logged in');
      call.exit(1);
    },
  },
}, async (home) => {
  const page = await home.page('/');
  const dialog = await openSettings(page);
  await dialog.getByRole('button', { name: '測試', exact: true }).click();
  await dialog.getByRole('alert').filter({ hasText: '測試沒通過' }).waitFor();
  assert.match(await dialog.innerText(), /還沒登入/);
  assert.doesNotMatch(await dialog.innerText(), /沒有存/);
  assert.match(await dialog.getByRole('button', { name: /^Claude Code/ }).innerText(), /測試沒通過/);
}));
