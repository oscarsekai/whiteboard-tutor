// 英文版的畫面：首次語言、整個走一遍沒有漢字、介面與課程語言分開、英文複習包、四種寬度。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import { englishTeacher } from './english-helpers.mjs';
import { attach, closeBrowser, contract, fakeModel, gate, modelMenu, raw, until, withHome } from './home-helpers.mjs';
import { choices, question, say, tempDir, write } from './helpers.mjs';
import { sideItems } from './browser.mjs';
import { chromium } from 'playwright';

after(closeBrowser);
const shots = process.env.WHITEBOARD_TUTOR_SHOTS; // 給人看的截圖放哪；沒給就不拍
const shot = async (page, name) => { if (shots) await page.screenshot({ path: path.join(shots, `${name}.png`) }); };

/** 畫面上看得到的字，加上 aria-label、placeholder、title、alt；語言切換的「中文」與 skip 裡學習者寫的內容不算。 */
const chineseOn = (page, skip = []) => page.evaluate((allowed) => {
  const han = /\p{Script=Han}/u;
  const found = [];
  const clean = (text) => allowed.reduce((t, a) => t.replaceAll(a, ''), text);
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n; (n = walker.nextNode());) {
    const el = n.parentElement;
    if (el.closest('script, style, [lang="zh-Hant"]') || !el.checkVisibility({ visibilityProperty: true })) continue;
    if (han.test(clean(n.data))) found.push(n.data.trim());
  }
  for (const el of document.querySelectorAll('[aria-label], [title], [placeholder], [alt]')) {
    for (const a of ['aria-label', 'title', 'placeholder', 'alt']) if (han.test(clean(el.getAttribute(a) ?? ''))) found.push(`${a}=${el.getAttribute(a)}`);
  }
  if (han.test(clean(document.title))) found.push(`標題=${document.title}`);
  return found;
}, skip);
const noChinese = async (page, where, skip) => assert.deepEqual(await chineseOn(page, skip), [], `${where} 沒有漢字`);
const button = (page, name) => page.getByRole('button', { name, exact: true });
const english = (home) => home.api('PUT', '/api/preferences', { language: 'en' });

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

contract('英文版 T3 首頁：課程紀錄、已刪除、教材、老師、模型選單、老師設定、自訂老師都沒有漢字', () => withHome({ teacher: englishTeacher(), agents: ['claude', 'codex'] }, async (home) => {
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
    await page.locator('input[type=file]').setInputFiles([{ name: 'a.zip', mimeType: 'application/zip', buffer: Buffer.from('x') }, { name: 'empty.txt', mimeType: 'text/plain', buffer: Buffer.from('') }, { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') }]);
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

/** 英文課的第二回合：請學習者寫；第三回合：考題。 */
const lessonTurns = () => {
  let n = 0;
  return englishTeacher({ final: (call) => call.commands([say('That is it for today'), write('summary', '<p>Key points</p>', 'one')]), turn: (call) => {
    n += 1;
    if (n === 1) return call.commands([say('Redis keeps its data in memory, so reads are quick.'), write('t1', '<h3>Why it is fast</h3><p>Reading memory takes about 100 ns.</p>', 'one', 'Why Redis is fast'), choices(['Continue', 'Another example'])]);
    if (n === 2) return call.commands([say('Now try it yourself.'), write('t2', '<p>10 000 reads per second</p>', 'one'), question('q2', '<p>How long do 10 000 reads take?</p>', 'one'), { do: 'ask', about: 'write', options: ['Give me a hint'] }]);
    return call.commands([say('One question for you.'), write(`t${n}`, '<p>One thread</p>', 'one'), question(`q${n}`, '<p>Which part is slow?</p>', 'one'), { ...choices(['The network', 'The memory']), about: 'quiz' }]);
  } });
};

contract('英文版 T3、T10 英文課從備課到複習包都沒有漢字；複習包離線能重播', () => {
  const wait = gate();
  const handlers = lessonTurns();
  const { plan } = handlers;
  handlers.plan = async (call) => { await wait.wait(); await plan(call); };
  return withHome({ teacher: handlers }, async (home) => {
    await english(home);
    const page = await home.page('/');
    await page.getByRole('textbox', { name: 'What do you want to learn?' }).fill('How Redis works');
    await button(page, 'Start class').click();
    await page.getByRole('heading', { name: 'Professor Wen is preparing' }).waitFor();
    await noChinese(page, '備課');
    await shot(page, '10-preparing');
    wait.open();
    const lessonId = decodeURIComponent(new URL(page.url()).pathname.split('/')[2]);
    await home.whenStatus(lessonId, 'ready');
    await page.goto(new URL(`/lessons/${encodeURIComponent(lessonId)}?cps=1000&wcps=1000`, home.base).href);
    await page.getByRole('button', { name: 'Continue class' }).click().catch(() => {});
    await page.locator('.wb-choice').first().waitFor();
    await noChinese(page, '上課');
    await shot(page, '11-lesson');
    await page.locator('.wb-raise-btn').click();
    await noChinese(page, '舉手');
    await shot(page, '12-raise-hand');
    await page.locator('.wb-tutor-btn').click();
    await page.locator('.wb-tutor-option', { hasText: 'Detective' }).waitFor();
    await noChinese(page, '換老師');
    await page.locator('.wb-tutor-option', { hasText: 'Detective' }).click();
    await page.getByText('Detective takes over next turn').waitFor();
    await button(page, 'Lesson plan').click();
    await page.locator('.wb-panel pre').filter({ hasText: 'Easy mistakes' }).waitFor();
    await noChinese(page, '教案');
    await button(page, 'Close').click();
    await page.locator('.wb-item[data-id=t1]').hover();
    await page.locator('.wb-bubble.is-open, .wb-bubble').first().waitFor();
    await noChinese(page, '點段落發問');
    await page.mouse.move(5, 500);
    await page.locator('.wb-choice').first().click();
    await page.locator('.wb-write').waitFor();
    assert.equal(await page.locator('.wb-write-label').innerText(), 'Write down your work or your thinking');
    await noChinese(page, '請學習者寫');
    await shot(page, '13-write');
    await page.locator('.wb-write').fill('10 000 x 100 ns = 1 ms');
    await button(page, 'Give it to the teacher').click();
    await page.locator('.wb-dontknow.is-shown').waitFor();
    assert.equal(await page.locator('.wb-dontknow').innerText(), 'I don’t know');
    await noChinese(page, '考題');
    await shot(page, '14-quiz');
    await page.locator('.wb-file').setInputFiles({ name: 'a.zip', mimeType: 'application/zip', buffer: Buffer.from('x') });
    await page.getByText('Only PDFs, images').waitFor();
    await noChinese(page, '收不下的教材');
    await button(page, 'End class').click();
    await page.getByText('This lesson is finished').waitFor();
    await page.getByRole('link', { name: 'Download review' }).waitFor();
    await noChinese(page, '下課');
    await shot(page, '15-finished');
    await button(page, 'Replay from start').click();
    await button(page, 'End replay').waitFor();
    await noChinese(page, '重播');

    const html = (await home.api('GET', `/api/lessons/${encodeURIComponent(lessonId)}/review`)).text;
    const file = path.join(tempDir(), 'review.html');
    fs.writeFileSync(file, html);
    const browser = await chromium.launch();
    try {
      const context = await browser.newContext({ offline: true, viewport: { width: 1440, height: 900 } });
      const review = await context.newPage();
      const errors = [];
      review.on('pageerror', (e) => errors.push(e.message));
      review.on('console', (m) => { if (m.type() === 'error' && !m.text().includes("directive 'webrtc'")) errors.push(m.text()); });
      await review.goto(`file://${file}?cps=1000&wcps=1000`);
      await button(review, 'Show all').click();
      await review.locator('.wb-item[data-id=summary]').waitFor({ timeout: 5000 });
      assert.equal(await review.evaluate(() => document.documentElement.lang), 'en');
      await noChinese(review, '複習包');
      await button(review, 'Lesson plan').click();
      await review.locator('.wb-panel pre').filter({ hasText: 'SECRET-SOLUTION' }).waitFor();
      await button(review, 'Close').click();
      await shot(review, '16-review');
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
    }
  });
});

contract('英文版 T3 英文介面的各種狀況：沒準備好、中斷、老師停下來、課不見了、連不到', () => withHome({ teacher: englishTeacher({ plan: (call) => call.say('## 奇怪的標題\nx\n') }) }, async (home) => {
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

contract('英文版 T9 英文介面打開中文課：外圍是英文，白板按鈕、快速回應、老師是中文；反過來也對', () => {
  const handlers = englishTeacher();
  const inEnglish = handlers.turn;
  return withHome({}, async (home) => {
    const zhLesson = await home.start('Redis');
    await home.whenStatus(zhLesson, 'ready');
    const file = path.join(home.lessonDir(zhLesson), 'lesson.json');
    const { language: _, ...old } = JSON.parse(fs.readFileSync(file, 'utf8'));
    fs.writeFileSync(file, JSON.stringify(old));
    await english(home);
    const page = await home.page(`/lessons/${zhLesson}`);
    await page.getByRole('button', { name: 'Continue class' }).click();
    await page.locator('.wb-choice').first().waitFor();
    assert.deepEqual([await page.locator('.wb-end').innerText(), await page.locator('.wb-raise-btn').innerText(), await page.locator('.wb-tutor-name').innerText()], ['結束課程', '舉手', '文老師']);
    assert.equal(await page.locator('.wb-side').getAttribute('aria-label'), 'Sidebar');
    // 側欄自己的字都跟介面；白板標題是課程內容，照舊
    assert.deepEqual(await sideItems(page), ['← Home', 'Boards in this lesson', '白板', 'This lesson', 'Big', 'Replay from start']);
    assert.equal(await page.locator('.wb-check').innerText(), 'Not checked online');
    assert.equal(await page.locator('.wb-side-btn').getAttribute('aria-label'), 'Close sidebar: Not checked online');
    assert.ok(await page.getByRole('link', { name: '← Home' }).count());
    await shot(page, '20-english-frame-chinese-lesson');
    await page.locator('.wb-raise-btn').click();
    await page.locator('.wb-quick button', { hasText: '舉個例子' }).click();
    await until(async () => (await home.lesson(zhLesson)).turns === 2, '中文課能繼續上');

    Object.assign(home.teacher.handlers, { ...handlers, turn: inEnglish });
    const enLesson = await home.start('How Redis works', { language: 'en' });
    await home.whenStatus(enLesson, 'ready');
    await home.api('PUT', '/api/preferences', { language: 'zh-Hant' });
    const other = await home.page(`/lessons/${enLesson}`);
    await other.getByRole('button', { name: '繼續上課' }).click();
    await other.locator('.wb-choice').first().waitFor();
    assert.deepEqual([await other.locator('.wb-end').innerText(), await other.locator('.wb-tutor-name').innerText(), await other.locator('.wb-side').getAttribute('aria-label')], ['End class', 'Professor Wen', '側欄']);
    assert.deepEqual(await sideItems(other), ['← 首頁', '這堂課的白板', 'Redis', '這堂課', '模型', '從頭重播']);
    assert.equal(await other.locator('.wb-check').innerText(), '這堂課沒有上網查證');
    assert.equal(await other.locator('.wb-side-btn').getAttribute('aria-label'), '收起側欄：這堂課沒有上網查證');
    await other.locator('.wb-raise-btn').click();
    await other.locator('.wb-quick button', { hasText: 'Give an example' }).click();
    await until(async () => (await home.lesson(enLesson)).turns === 2, '英文課能繼續上');
  });
});
