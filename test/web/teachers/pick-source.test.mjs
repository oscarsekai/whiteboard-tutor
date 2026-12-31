// 老師設定：有哪些來源、換成哪一個、換模型：T40、T41、T43、T49、T52。
import assert from 'node:assert/strict';
import { after } from 'node:test';
import { closeBrowser, contract, withHome } from '../../home-helpers.mjs';
import { gate } from '../../fake-teacher.mjs';
import { openSettings } from '../../model-menu.mjs';
import { item, shows, teachers } from './settings-helpers.mjs';

after(closeBrowser);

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

const INSTALL_GUIDES = {
  'Claude Code': 'https://code.claude.com/docs/en/setup',
  Codex: 'https://learn.chatgpt.com/docs/codex/cli',
  Antigravity: 'https://antigravity.google/docs/getting-started/?tab=cli',
};
for (const { language, locale, installed, open, title, words, label } of [
  {
    language: '中文',
    locale: 'zh-TW',
    installed: ['codex', 'Codex'],
    open: ['換 AI 模型', /^老師設定/],
    title: '老師用什麼跑？',
    words: '安裝說明',
    label: (name) => `${name} 的安裝說明`,
  },
  {
    language: '英文',
    locale: 'en-US',
    installed: ['claude', 'Claude Code'],
    open: ['Change AI model', /^Teacher settings/],
    title: 'What does your teacher run on?',
    words: 'How to install',
    label: (name) => `How to install ${name}`,
  },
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

contract('T41、T49、T52 沒測過的按「用這個」會先測：沒通過就逐項說明、原本的來源不變；修好再按就換過去，看不懂圖只是標示', () => withHome({
  agents: ['claude', 'codex'], teacher: {},
}, async (home) => {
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
