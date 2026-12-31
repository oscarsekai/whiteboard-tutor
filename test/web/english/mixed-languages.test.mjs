// 中英文混在一起時：英文課從終端機開、英文介面裡學習者自己的中文、給老師的紀錄、教案預留長度、中文介面的排法不變。
import '../../web-modules.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import { eventLine } from '../../../server/teacher/prompt.ts';
import { closeBrowser as closeLiveBrowser, liveSession } from '../../browser.mjs';
import { englishTeacher } from '../../english-helpers.mjs';
import { addModel } from '../../fake-model.mjs';
import { closeBrowser, contract, withHome, withModel } from '../../home-helpers.mjs';
import { until } from '../../fake-teacher.mjs';
import { choices, events, question, say, write } from '../../helpers.mjs';

const { serverText } = await import('../../../web/src/shared/domain/serverText/index.ts');

after(closeBrowser);
after(closeLiveBrowser);

/** 改一堂課的 JSON 檔。 */
function rewrite(file, change) {
  fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), ...change }));
}

test('英文課從終端機開：白板的字是英文，每個快速回應與「不知道」都送得出去；終端機自己的訊息是中文', async () => {
  const s = await liveSession({ before: ({ dir }) => rewrite(path.join(dir, 'lesson.json'), { language: 'en' }) });
  try {
    const quiz = (n) =>
      s.turn([
        say('Pick one'),
        write(`t${n}`, '<p>Board</p>', 'one', 'One'),
        question(`q${n}`, '<p>Which one?</p>', 'one'),
        { ...choices(['A', 'B']), about: 'quiz' },
      ]);
    const wanted = ['I didn’t get it, try another way', 'More detail', 'Give an example', 'I don’t know'];
    for (const [i, name] of wanted.entries()) {
      quiz(i + 1);
      await s.page.locator('.wb-dontknow.is-shown').waitFor();
      if (name !== 'I don’t know') await s.page.getByRole('button', { name: 'Raise hand' }).click();
      await s.page.getByRole('button', { name, exact: true }).click();
      await until(() => events(s.dir).some((e) => e.type === 'quick' && e.text === name), `收到「${name}」`);
      assert.equal(await s.page.locator('.wb-status').innerText(), '老師正在準備…');
    }
    assert.equal(await s.page.locator('.wb-side').getAttribute('aria-label'), '側欄');
    assert.deepEqual(s.errors, []);
  } finally {
    await s.close();
  }
});

test('英文介面的 server 說明：學習者的檔名與資料夾照原樣，只有 server 寫的字換成英文', () => {
  assert.equal(serverText('找不到程式「我的老師」', 'en'), 'Can’t find the program “我的老師”');
  assert.equal(serverText('開放的資料夾 /筆記、講義/物理 換了位置，請在老師設定重新填', 'en'), 'Open folder /筆記、講義/物理 has moved. Enter it again in teacher settings');
  assert.match(serverText('開放的資料夾 /筆記：找不到這個資料夾', 'en'), /^Open folder \/筆記: [ -~’]+$/);
  assert.match(serverText('/工具/我的老師：程式換了位置，請填它現在真正的位置', 'en'), /^\/工具\/我的老師: [ -~’]+$/);
  assert.match(serverText('沒通過「啟動得了、連得上」：找不到程式「我的老師」', 'en'), /^Didn’t pass “[ -~’]+”: Can’t find the program “我的老師”$/);
  // 程式啟動不了：系統的錯誤訊息裡夾著學習者的路徑
  assert.equal(serverText('Error: spawn /工具/我的老師 EACCES', 'en'), 'Error: spawn /工具/我的老師 EACCES');
  // 名字剛好跟 server 的說明一樣也不翻譯
  assert.equal(serverText('找不到程式「預設模型」', 'en'), 'Can’t find the program “預設模型”');
});

contract('英文介面：老師讀不到的教材檔名全部照原樣列出；中文課的教案問題照原樣顯示', () =>
  withHome({ teacher: { plan: (call) => call.say('## 奇怪的標題\nx\n') } }, async (home) => {
    await home.api('PUT', '/api/preferences', { language: 'en' });
    const id = await home.start('光');
    await home.whenStatus(id, 'not_ready');
    const { detail } = (await home.lesson(id)).error;
    assert.match(detail, /缺少段落/);
    const page = await home.page(`/lessons/${id}`, { locale: 'en-US' });
    await page.getByText('The lesson plan your teacher wrote is incomplete.').waitFor();
    assert.equal(await page.locator('pre').innerText(), detail);

    // 首頁擋得住讀不到的教材，這個原因要教材在開課後才讀不到；直接寫成那個樣子
    await home.restart('SIGTERM', () =>
      rewrite(path.join(home.lessonDir(id), 'home.json'), { error: { code: 'unreadable', detail: '物理筆記.pdf、a.png' } }),
    );
    await page.reload();
    await page.getByText('This teacher can’t read the attached materials.').waitFor();
    assert.equal(await page.locator('pre').innerText(), '物理筆記.pdf、a.png');
  }));

test('換老師的紀錄：英文課給老師英文名字，中文課給中文名字', () => {
  const changed = { seq: 1, name: 'tutor_changed', turn: 1, timestamp: '', tutor: 'detective' };
  assert.match(eventLine(changed, 'en'), /Detective/);
  assert.ok(!eventLine(changed, 'en').includes('偵探'));
  assert.equal(eventLine(changed, 'zh-Hant'), '學習者把老師換成偵探。');
  assert.equal(eventLine({ ...changed, tutor: 'my-1' }, 'en'), '學習者把老師換成自訂的老師。');
});

contract('英文課開課前替教案留的長度照字母數，是中文課的三倍', () => withModel({}, async (home, service) => {
  const mine = await addModel(home, service, { maxChars: 30_000 });
  await home.api('PUT', '/api/teachers/default', { id: mine.id });
  const over = async (language) => {
    const data = Buffer.from('長'.repeat(40_000)).toString('base64');
    const { json } = await home.api('POST', '/api/materials', { kind: 'file', name: '長文.txt', data });
    const res = await home.api('POST', '/api/lessons', { topic: '', mode: 'topic', materialIds: [json.id], language });
    assert.equal(res.json.error.code, 'too_long');
    return Number(/約 (\d+) 字/.exec(res.json.error.message)[1]);
  };
  // 教案多留 6000，其他是英文課多出來的規則
  const more = await over('en') - await over('zh-Hant');
  assert.ok(more > 6000 && more < 8500, `多留了 ${more}`);
}));

/** 舉手鈕離右邊多遠、示範句最多幾行。 */
const layout = (page) => page.evaluate(() => ({
  right: getComputedStyle(document.querySelector('.wb-raise')).right,
  lines: getComputedStyle(document.querySelector('.wb-tutor-option small')).webkitLineClamp,
}));
/** 自訂老師的「怎麼講話」框，字很多時有沒有自己長高。 */
async function grows(page, { create, label }) {
  await page.locator('.wb-tutor-btn').click();
  await page.getByRole('button', { name: create }).click();
  const box = page.getByRole('textbox', { name: label });
  const height = () => box.evaluate((el) => el.offsetHeight);
  const before = await height();
  await box.fill('one line\n'.repeat(8));
  return await height() > before;
}
contract('手機寬度的排法：中文維持原樣，英文才讓位；課程與介面語言不同時照那塊字的語言', () => withHome({ teacher: englishTeacher() }, async (home) => {
  const english = await home.start('How Redis works', { language: 'en' });
  await home.whenStatus(english, 'ready');
  Object.assign(home.teacher.handlers, { plan: undefined, turn: undefined });
  const chinese = await home.start('Redis');
  await home.whenStatus(chinese, 'ready');
  const own = { 'zh-Hant': { create: '＋ 自訂老師', label: /怎麼講話/ }, en: { create: '+ Create a teacher', label: /How they talk/ } };
  for (const frame of ['zh-Hant', 'en']) {
    await home.api('PUT', '/api/preferences', { language: frame });
    for (const [id, language] of [[chinese, 'zh-Hant'], [english, 'en']]) {
      const page = await home.page(`/lessons/${id}`, { width: 390 });
      await page.getByRole('button', { name: frame === 'en' ? 'Continue class' : '繼續上課' }).click();
      await page.locator('.wb-choice').first().waitFor();
      const where = `介面 ${frame}、課程 ${language}`;
      assert.deepEqual(await layout(page), language === 'en' ? { right: '96px', lines: '3' } : { right: '84px', lines: '2' }, where);
      assert.equal(await grows(page, { create: own[language].create, label: own[frame].label }), frame === 'en', `${where}：怎麼講話的框`);
    }
  }
}));
