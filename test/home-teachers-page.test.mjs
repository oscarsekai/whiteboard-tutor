// 老師設定的對話框：T40、T41、T43、T44、T45、T48、T49、T52。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import { closeBrowser, contract, fakeComputer, fakeModel, gate, modelButton, openSettings, recordingTeacher, until, withHome } from './home-helpers.mjs';

after(closeBrowser);

/** 首頁按鈕上寫的模型。 */
const shows = (page, name) => modelButton(page).filter({ hasText: name }).waitFor();
const teachers = async (home) => (await home.api('GET', '/api/teachers')).json;
const item = (dialog, name) => dialog.getByRole('listitem').filter({ hasText: name });

contract('T40 電腦上只有其中一家：只有那一家可以選，其他標示沒有安裝', () => withHome({ agents: ['codex'] }, async (home) => {
  const page = await home.page('/');
  await shows(page, '預設模型');
  const dialog = await openSettings(page);
  const codex = dialog.getByRole('button', { name: /^Codex/ });
  assert.ok(await codex.isEnabled());
  assert.match(await codex.innerText(), /使用中/);
  for (const name of ['Claude Code', 'Antigravity']) {
    const other = dialog.getByRole('button', { name: new RegExp(`^${name}`) });
    assert.ok(await other.isDisabled(), name);
    assert.match(await other.innerText(), /沒有安裝/);
  }
  assert.match(await dialog.innerText(), /要等整回合寫完才開始播/, 'Codex 的提醒');
}));

const INSTALL_GUIDES = { 'Claude Code': 'https://code.claude.com/docs/en/setup', Codex: 'https://learn.chatgpt.com/docs/codex/cli', Antigravity: 'https://antigravity.google/docs/getting-started/?tab=cli' };
for (const { language, locale, installed, open, title, words, label } of [
  { language: '中文', locale: 'zh-TW', installed: ['codex', 'Codex'], open: ['換 AI 模型', /^老師設定/], title: '老師用什麼跑？', words: '安裝說明', label: (name) => `${name} 的安裝說明` },
  { language: '英文', locale: 'en-US', installed: ['claude', 'Claude Code'], open: ['Change AI model', /^Teacher settings/], title: 'What does your teacher run on?', words: 'How to install', label: (name) => `How to install ${name}` },
]) {
  contract(`${language}的老師設定：沒安裝的那幾家旁邊有安裝說明，開新分頁；裝好的沒有`, () => withHome({ agents: [installed[0]] }, async (home) => {
    const page = await home.page('/', { locale });
    await page.getByTitle(open[0]).click();
    await page.getByRole('button', { name: open[1] }).click();
    const dialog = page.getByRole('dialog', { name: title, exact: true });
    await dialog.getByRole('button', { name: new RegExp(`^${installed[1]}`) }).waitFor();
    const missing = Object.entries(INSTALL_GUIDES).filter(([name]) => name !== installed[1]);
    assert.equal(await dialog.getByRole('link').count(), missing.length, '只有沒安裝的兩家');
    for (const [name, url] of missing) {
      const link = dialog.getByRole('link', { name: label(name), exact: true });
      assert.equal(await link.innerText(), words);
      assert.deepEqual(await link.evaluate((el) => [el.href, el.target, el.rel]), [url, '_blank', 'noopener noreferrer']);
    }
  }));
}

contract('T41、T49、T52 沒測過的按「用這個」會先測：沒通過就逐項說明、原本的來源不變；修好再按就換過去，看不懂圖只是標示', () => withHome({ agents: ['claude', 'codex'], teacher: {} }, async (home) => {
  const page = await home.page('/');
  await shows(page, 'Big');
  let dialog = await openSettings(page);
  await dialog.getByRole('button', { name: /^Codex/ }).click();
  assert.match(await dialog.getByRole('button', { name: /^Codex/ }).innerText(), /還沒測過/);

  const hold = gate();
  home.teacher.handlers.check = async (call) => {
    await hold.wait();
    if (call.prompt.includes('格式測試')) call.say('我不會寫這種格式');
    else await home.teacher.defaults.check(call);
  };
  await dialog.getByRole('button', { name: '用這個' }).click();
  await dialog.getByRole('button', { name: '測試中…' }).waitFor();
  assert.ok(await dialog.getByRole('button', { name: '用這個' }).isDisabled(), '測試中不能再按');
  await dialog.getByRole('button', { name: /^Claude Code/ }).click();
  assert.equal(await dialog.getByRole('button', { name: '測試中…' }).count(), 0, '沒在測的那一家不說在測');
  await page.reload();
  dialog = await openSettings(page);
  await dialog.getByRole('button', { name: /^Codex/ }).click();
  await dialog.getByRole('button', { name: '測試中…' }).waitFor(); // 重新整理後還看得出來
  assert.equal(home.teacher.calls.filter((c) => c.agent !== 'codex' && c.step !== 'models').length, 0);
  hold.open();
  await dialog.getByRole('alert').filter({ hasText: '測試沒通過' }).waitFor(); // 測完自己更新
  assert.match(await item(dialog, '寫得出白板的格式').innerText(), /沒通過[\s\S]*只收到 0 條/);
  assert.match(await item(dialog, '讀檔工具關掉了').innerText(), /：通過/);
  assert.equal((await teachers(home)).defaultId, 'claude');
  await page.keyboard.press('Escape');
  await shows(page, 'Big');

  delete home.teacher.handlers.check;
  dialog = await openSettings(page);
  await dialog.getByRole('button', { name: /^Codex/ }).click();
  await dialog.getByRole('button', { name: '用這個' }).click();
  await dialog.waitFor({ state: 'detached' });
  await shows(page, '預設模型'); // Codex 的清單第一個
  assert.equal((await teachers(home)).defaultId, 'codex');
  dialog = await openSettings(page);
  assert.match(await dialog.getByRole('button', { name: /^Codex/ }).innerText(), /不能看圖/);
  assert.ok(await dialog.getByRole('button', { name: '使用中', exact: true }).isDisabled());
}));

contract('T43 換模型與思考強度：老師收到新設定，重新啟動後畫面上還在', () => withHome({}, async (home) => {
  const page = await home.page('/');
  let dialog = await openSettings(page);
  await dialog.getByLabel('模型').fill('opus-test');
  await dialog.getByLabel('思考強度').selectOption('high');
  await dialog.getByRole('button', { name: '用這個' }).click();
  await dialog.waitFor({ state: 'detached' });
  await home.restart();
  await page.reload();
  dialog = await openSettings(page);
  assert.equal(await dialog.getByLabel('模型').inputValue(), 'opus-test');
  assert.equal(await dialog.getByLabel('思考強度').inputValue(), 'high');
  await page.keyboard.press('Escape');
  await home.whenStatus(await home.start('光'), 'ready');
  const { args } = home.teacher.of('turn')[0];
  assert.deepEqual(args.slice(args.indexOf('--model')), ['--model', 'opus-test', '--effort', 'high']);
}));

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

test('T48b 模型 API 還差什麼會說明；最多能收的字數會存下來；勾過清除 key 再換別家，新填的 key 不會被丟掉', () => withHome({ agents: [], env: { WHITEBOARD_TUTOR_ANTHROPIC_URL: 'http://127.0.0.1:9' } }, async (home) => {
  const mine = (await home.api('POST', '/api/teachers', { kind: 'api', name: '我的', model: 'm', api: { provider: 'compatible', baseUrl: 'http://127.0.0.1:9/v1', key: 'sk-old-key' } })).json;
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

contract('T49e 使用中的來源沒改設定、重測沒通過：只說沒通過，不說設定沒有存', () => withHome({ teacher: { check: (call) => { call.stderr('Not logged in'); call.exit(1); } } }, async (home) => {
  const page = await home.page('/');
  const dialog = await openSettings(page);
  await dialog.getByRole('button', { name: '測試', exact: true }).click();
  await dialog.getByRole('alert').filter({ hasText: '測試沒通過' }).waitFor();
  assert.match(await dialog.innerText(), /還沒登入/);
  assert.doesNotMatch(await dialog.innerText(), /沒有存/);
  assert.match(await dialog.getByRole('button', { name: /^Claude Code/ }).innerText(), /測試沒通過/);
}));
