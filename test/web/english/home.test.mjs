// 英文介面：首次語言、首頁與各種狀況整個走一遍沒有漢字。
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { englishTeacher } from '../../english-helpers.mjs';
import { closeBrowser, contract, raw, withHome } from '../../home-helpers.mjs';
import { fakeModel } from '../../fake-model.mjs';
import { until } from '../../fake-teacher.mjs';
import { say } from '../../helpers.mjs';
import { button, english, noChinese, shot } from './page-helpers.mjs';

after(closeBrowser);

test('英文版 T1、T2 首次照瀏覽器的語言；切換之後記得，重新整理也不會先閃中文；打到一半的字還在', () => withHome({}, async (home) => {
  const en = await home.page('/', { locale: 'en-US' });
  await en.getByRole('heading', { name: 'What do you want to understand today?' }).waitFor();
  assert.equal(await en.evaluate(() => document.documentElement.lang), 'en');
  assert.equal(await en.title(), 'Whiteboard Tutor');
  const zh = await home.page('/', { locale: 'zh-TW' });
  await zh.getByRole('heading', { name: '今天想弄懂什麼？' }).waitFor();
  assert.equal(await zh.evaluate(() => document.documentElement.lang), 'zh-Hant');
  await zh.getByRole('textbox').fill('寫到一半');
  await button(zh, 'English').click();
  await zh.getByRole('heading', { name: 'What do you want to understand today?' }).waitFor();
  assert.equal(await zh.getByRole('textbox', { name: 'What do you want to learn?' }).inputValue(), '寫到一半');
  await until(async () => (await home.api('GET', '/api/preferences')).json.language === 'en', '記住語言');
  await zh.reload();
  await zh.getByRole('heading', { name: 'What do you want to understand today?' }).waitFor();
  assert.match((await raw(home.base, '/', { headers: { cookie: home.cookie() } })).text, /<html lang="en" data-language="en"/);
  await button(zh, '中文').click();
  await zh.getByRole('heading', { name: '今天想弄懂什麼？' }).waitFor();
}));

test('英文版：語言沒記成時照選的顯示，並且說出來', () => withHome({}, async (home) => {
  const page = await home.page();
  await page.route('**/api/preferences', (r) => (r.request().method() === 'PUT' ? r.abort() : r.continue()));
  await button(page, 'English').click();
  await page.getByText('Your language choice wasn’t saved, but it is used for now.').waitFor();
  await page.getByRole('heading', { name: 'What do you want to understand today?' }).waitFor();
}));

contract('英文版 T3 首頁：課程紀錄、已刪除、教材、老師、模型選單、老師設定、自訂老師都沒有漢字', () =>
  withHome({ teacher: englishTeacher(), agents: ['claude', 'codex'] }, async (home) => {
    const service = await fakeModel();
    try {
      await english(home);
      const first = await home.page('/');
      await first.getByText('First time here?').waitFor();
      await noChinese(first, '第一次的首頁');
      await shot(first, '01-home-first');
      await home.api('POST', '/api/teachers', { kind: 'api', model: 'local', api: { provider: 'compatible', baseUrl: service.url } });
      await home.api('POST', '/api/teachers', { kind: 'command', command: { file: '/bin/cat', args: [] } });
      const done = await home.start('How Redis works', { language: 'en' });
      await home.whenStatus(done, 'ready');
      const gone = await home.start('Deleted lesson', { language: 'en', mode: 'exam' });
      await home.whenStatus(gone, 'ready');
      await home.api('DELETE', `/api/lessons/${gone}`);
      const page = await home.page('/');
      await page.getByRole('complementary', { name: 'Your lessons' }).getByText('Stopped at turn 1').waitFor();
      await noChinese(page, '有課的首頁');
      await shot(page, '02-home');
      for (const goal of ['Exam prep', 'Solve a problem', 'Understand']) {
        // 換目的時標題的行數會變，整塊會移動；點標籤會等它停下來，不會點偏
        const radio = page.getByRole('radio', { name: goal });
        await page.locator('label', { has: radio }).click();
        await until(() => radio.isChecked(), `選了 ${goal}`);
        await noChinese(page, goal);
      }
      await page.getByRole('button', { name: 'Rename: How Redis works' }).click();
      await page.getByRole('textbox', { name: 'Lesson name' }).fill(' ');
      await noChinese(page, '改名');
      await button(page, 'Close').click();
      await button(page, 'Recently deleted').click();
      await page.getByText('Deleted: Today').waitFor();
      await page.getByRole('button', { name: 'Delete forever: Deleted lesson' }).click();
      await page.getByRole('dialog', { name: 'Delete this lesson forever?' }).waitFor();
      await noChinese(page, '永久刪除');
      await button(page, 'Close').click();
      await page.getByRole('button', { name: 'Restore: Deleted lesson' }).click();
      await page.getByText('No deleted lessons.').waitFor();
      await noChinese(page, '最近刪除');
      // 教材
      await page.locator('input[type=file]').setInputFiles([
        { name: 'a.zip', mimeType: 'application/zip', buffer: Buffer.from('x') },
        { name: 'empty.txt', mimeType: 'text/plain', buffer: Buffer.from('') },
        { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') },
      ]);
      await page.getByText('“empty.txt” wasn’t attached: The file is empty').waitFor();
      await page.getByRole('button', { name: 'Remove notes.txt' }).waitFor();
      await noChinese(page, '教材');
      await button(page, 'Attach a link').click();
      await page.getByRole('textbox', { name: 'Link' }).fill('abc');
      await button(page, 'Attach').click();
      await page.getByRole('alert').filter({ hasText: 'has to start with http' }).waitFor();
      await noChinese(page, '附網址');
      await button(page, 'Close').click();
      // 老師與自訂老師
      await page.getByRole('button', { name: /^Change teacher: / }).click();
      await page.getByRole('dialog', { name: 'Pick a teacher' }).waitFor();
      await noChinese(page, '選老師');
      await shot(page, '03-teachers');
      await button(page, '+ Create a teacher').click();
      await noChinese(page, '自訂老師');
      await button(page, 'Grandma').click();
      await button(page, 'Hear a sample').click();
      await page.getByText('“Let me tell you slowly.”').waitFor();
      await noChinese(page, '試講');
      await shot(page, '04-create-teacher');
      home.teacher.handlers.voice = (call) => { call.stderr('奇怪的訊息\n'); call.exit(3); };
      await button(page, 'Hear another sample').click();
      await page.getByRole('alert').filter({ hasText: 'You can save anyway.' }).waitFor();
      await noChinese(page, '試講失敗');
      await button(page, 'Save and use').click();
      await page.getByRole('button', { name: 'Change teacher: Grandma' }).click();
      await page.getByText('Your own').waitFor();
      await noChinese(page, '有自訂老師的清單');
      await page.getByRole('button', { name: 'Edit Grandma' }).click();
      await button(page, 'Delete this teacher').click();
      await noChinese(page, '刪除老師');
      await button(page, 'Delete').click();
      await page.getByRole('dialog', { name: 'Pick a teacher' }).waitFor();
      await button(page, 'Close').click();
      // 模型選單與老師設定
      await page.getByTitle('Change AI model').click();
      const menu = page.getByRole('dialog', { name: 'Change AI model' });
      await menu.getByRole('group', { name: 'Models' }).getByRole('button', { name: 'Big' }).waitFor();
      await menu.getByRole('group', { name: 'Models' }).getByRole('button', { name: 'Big' }).click();
      for (const tab of await menu.getByRole('group', { name: 'Source' }).getByRole('button').all()) {
        if (/^Teacher settings/.test(await tab.getAttribute('aria-label'))) continue;
        await tab.click();
        await noChinese(page, `模型選單 ${await tab.getAttribute('aria-label')}`);
      }
      await shot(page, '05-models');
      await menu.getByRole('button', { name: /^Teacher settings/ }).click();
      const settings = page.getByRole('dialog', { name: 'What does your teacher run on?' });
      home.teacher.handlers.check = (call) => (call.prompt.includes('工具測試') ? call.say('讀不到\n') : call.say('nothing\n'));
      for (const kind of ['Agent on this computer', 'Your own command', 'Model API']) {
        await button(settings, kind).click();
        await noChinese(page, `老師設定 ${kind}`);
        await shot(page, `06-settings-${kind.replaceAll(' ', '-')}`);
      }
      await button(settings, 'Your own command').click();
      await button(settings, 'Test').click();
      await settings.getByText(/Didn’t pass, so it can’t be used/).waitFor();
      await noChinese(page, '測試沒通過');
      await button(settings, '+ Add one').click();
      await settings.getByRole('textbox', { name: 'Name' }).fill('x');
      await settings.getByText('Enter the program.').waitFor();
      await noChinese(page, '新增來源');
    } finally {
      await service.close();
    }
  }));

contract('英文版 T3 英文介面的各種狀況：沒準備好、中斷、老師停下來、課不見了、連不到', () =>
  withHome({ teacher: englishTeacher({ plan: (call) => call.say('## 奇怪的標題\nx\n') }) }, async (home) => {
    await english(home);
    const id = await home.start('How Redis works', { language: 'en' });
    await home.whenStatus(id, 'not_ready');
    const page = await home.page(`/lessons/${id}`);
    await page.getByText('The lesson plan your teacher wrote is incomplete.').waitFor();
    assert.match(await page.locator('pre').innerText(), /Missing section/);
    await noChinese(page, '沒準備好');
    delete home.teacher.handlers.plan;
    home.teacher.handlers.plan = englishTeacher().plan;
    for (const [stderr, says] of [['Please run /login', /isn’t signed in|went wrong/], ['壞掉了', /went wrong/]]) {
      home.teacher.handlers.turn = (call) => { call.stderr(`${stderr}\n`); call.exit(2); };
      await page.getByRole('button', { name: 'Try again' }).click();
      await until(async () => { const l = await home.lesson(id); return ['not_ready', 'interrupted'].includes(l.status); }, '停下來');
      await page.getByRole('alert').filter({ hasText: says }).first().waitFor();
      await noChinese(page, stderr);
    }
    await page.getByRole('button', { name: 'Change AI', exact: true }).click();
    await page.getByRole('dialog', { name: 'Change this lesson’s AI model' }).waitFor();
    await noChinese(page, '換這堂課的模型');
    const missing = await home.page('/lessons/nothing');
    await missing.getByText('Can’t find this lesson. It may have been deleted.').waitFor();
    await noChinese(missing, '課不見了');
    await home.api('POST', '/api/lessons', {});
    const start = await home.page('/');
    await start.route('**/api/lessons', (r) => (r.request().method() === 'POST' ? r.abort() : r.continue()));
    await start.getByRole('textbox', { name: 'What do you want to learn?' }).fill('x');
    await button(start, 'Start class').click();
    await start.getByText('Can’t reach Whiteboard Tutor.').waitFor();
    await noChinese(start, '連不到');
  }));
