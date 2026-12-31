// 英文課的畫面：從備課到複習包沒有漢字、介面與課程語言分開。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after } from 'node:test';
import { chromium } from 'playwright';
import { englishTeacher } from '../../english-helpers.mjs';
import { closeBrowser, contract, withHome } from '../../home-helpers.mjs';
import { gate, until } from '../../fake-teacher.mjs';
import { choices, question, say, tempDir, write } from '../../helpers.mjs';
import { sideItems } from '../../browser.mjs';
import { button, english, noChinese, shot } from './page-helpers.mjs';

after(closeBrowser);

/** 英文課的第二回合：請學習者寫；第三回合：考題。 */
const lessonTurns = () => {
  let n = 0;
  return englishTeacher({
    final: (call) => call.commands([say('That is it for today'), write('summary', '<p>Key points</p>', 'one')]),
    turn: (call) => {
      n += 1;
      if (n === 1)
        return call.commands([
          say('Redis keeps its data in memory, so reads are quick.'),
          write('t1', '<h3>Why it is fast</h3><p>Reading memory takes about 100 ns.</p>', 'one', 'Why Redis is fast'),
          choices(['Continue', 'Another example']),
        ]);
      if (n === 2)
        return call.commands([
          say('Now try it yourself.'),
          write('t2', '<p>10 000 reads per second</p>', 'one'),
          question('q2', '<p>How long do 10 000 reads take?</p>', 'one'),
          { do: 'ask', about: 'write', options: ['Give me a hint'] },
        ]);
      return call.commands([
        say('One question for you.'),
        write(`t${n}`, '<p>One thread</p>', 'one'),
        question(`q${n}`, '<p>Which part is slow?</p>', 'one'),
        { ...choices(['The network', 'The memory']), about: 'quiz' },
      ]);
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
    assert.deepEqual(
      [
        await page.locator('.wb-end').innerText(),
        await page.locator('.wb-raise-btn').innerText(),
        await page.locator('.wb-tutor-name').innerText(),
      ],
      ['結束課程', '舉手', '文老師'],
    );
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
    assert.deepEqual(
      [
        await other.locator('.wb-end').innerText(),
        await other.locator('.wb-tutor-name').innerText(),
        await other.locator('.wb-side').getAttribute('aria-label'),
      ],
      ['End class', 'Professor Wen', '側欄'],
    );
    assert.deepEqual(await sideItems(other), ['← 首頁', '這堂課的白板', 'Redis', '這堂課', '模型', '從頭重播']);
    assert.equal(await other.locator('.wb-check').innerText(), '這堂課沒有上網查證');
    assert.equal(await other.locator('.wb-side-btn').getAttribute('aria-label'), '收起側欄：這堂課沒有上網查證');
    await other.locator('.wb-raise-btn').click();
    await other.locator('.wb-quick button', { hasText: 'Give an example' }).click();
    await until(async () => (await home.lesson(enLesson)).turns === 2, '英文課能繼續上');
  });
});
