// 首頁左邊的課程紀錄：每一列的內容、改名、刪除與復原、最近刪除：T56、T59、T67、T69–T71、T94、T103。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import { newLesson, sendTurn } from '../../helpers.mjs';
import { startServer } from '../../server-helpers.mjs';
import { closeBrowser, withHome } from '../../home-helpers.mjs';
import { gate, plainTurn, until } from '../../fake-teacher.mjs';

after(closeBrowser);

const records = (page) => page.getByRole('complementary', { name: '課程紀錄' });
const row = (page, title) => records(page).getByRole('listitem').filter({ hasText: title });
const button = (page, name) => page.getByRole('button', { name, exact: true });
const dialog = (page, name) => page.getByRole('dialog', { name });
const focused = (locator) => locator.evaluate((e) => e === document.activeElement);
const ids = async (home, query = '') => (await home.api('GET', `/api/lessons${query}`)).json.lessons.map((l) => l.id);
/** 在終端機開一堂課，上完第一回合。 */
const past = (home, title) => {
  const dir = newLesson(home.h, title);
  sendTurn(home.h, dir, plainTurn(1));
  return { dir, id: path.basename(dir) };
};

test('T56 每一列有目的、日期、狀態與上課時間：事件間隔 1 分鐘與 20 分鐘的課顯示 6 分鐘', () => withHome({}, async (home) => {
  const { dir } = past(home, '黑洞');
  const edit = (file, change) => fs.writeFileSync(path.join(dir, file), change(fs.readFileSync(path.join(dir, file), 'utf8')));
  edit('lesson.json', (text) => JSON.stringify({ ...JSON.parse(text), mode: 'exam' }));
  const end = new Date();
  end.setDate(end.getDate() - 1);
  edit('events.jsonl', () => [21, 20, 0].map((ago, i) => `${JSON.stringify({
    seq: i + 1, timestamp: new Date(end - ago * 60_000).toISOString(), turn: 0, name: i ? 'learner_said' : 'session_started',
    ...(i ? { type: 'chat', text: '問' } : {}),
  })}\n`).join(''));
  const page = await home.page();
  assert.deepEqual((await row(page, '黑洞').innerText()).split('\n').filter(Boolean), ['黑洞', '昨天，停在第 1 回合', '準備考試・上了 6 分鐘']);
}));

test('T59 有壞掉的課程資料夾：其他課照常列出，紀錄欄說有 1 堂讀不出來', () => withHome({}, async (home) => {
  const broken = path.join(home.h.home, 'lessons', 'broken');
  fs.mkdirSync(broken, { recursive: true });
  fs.writeFileSync(path.join(broken, 'lesson.json'), '{ 寫到一半');
  const page = await home.page();
  await records(page).getByText('有 1 堂讀不出來').waitFor();
  assert.equal(await page.getByText('第一次來？').count(), 0, '不是沒上過課');
  past(home, '黑洞');
  await page.reload();
  await row(page, '黑洞').waitFor();
  await records(page).getByText('有 1 堂讀不出來').waitFor();
}));

test('T69、T94 只用鍵盤改名：紀錄欄、接著上、開著的白板頁都是新名字；空白不能存；Esc 收起，焦點回到原本的按鈕', () => withHome({}, async (home) => {
  const { id } = past(home, '舊的名字');
  const page = await home.page();
  const board = await home.page(`/lessons/${id}`, { width: 1600 }); // 夠寬才看得到課名
  await board.getByText('舊的名字').first().waitFor();
  const rename = button(page, '改名：舊的名字');
  const name = page.getByRole('textbox', { name: '課名' });
  await records(page).getByRole('link', { name: '舊的名字' }).focus();
  await page.keyboard.press('Tab');
  assert.equal(await focused(rename), true);
  await page.keyboard.press('Enter');
  await dialog(page, '改課名').waitFor();
  assert.deepEqual([await name.inputValue(), await focused(name)], ['舊的名字', true]);
  await page.keyboard.press('Escape');
  await dialog(page, '改課名').waitFor({ state: 'detached' });
  assert.equal(await focused(rename), true);

  await page.keyboard.press('Enter');
  await name.fill('　 ');
  await dialog(page, '改課名').getByText('課名不能是空白').waitFor();
  assert.equal(await button(page, '存檔').isDisabled(), true);
  await page.keyboard.press('Enter');
  assert.equal((await home.lesson(id)).title, '舊的名字');
  await name.fill(' 新的名字 ');
  await page.route('**/api/lessons/*', (route) => (route.request().method() === 'PATCH' ? route.abort() : route.continue()));
  await page.keyboard.press('Enter');
  await dialog(page, '改課名').getByText('連不到白板家教').waitFor();
  assert.equal(await name.inputValue(), ' 新的名字 ', '沒存成時打的字還在');
  await page.unroute('**/api/lessons/*');
  await button(page, '存檔').press('Enter');
  await dialog(page, '改課名').waitFor({ state: 'detached' });
  await row(page, '新的名字').waitFor();
  await page.getByRole('link', { name: '接著上 新的名字' }).waitFor();
  await board.getByText('新的名字').first().waitFor();
  assert.equal(await board.title(), '新的名字｜白板家教');
  assert.equal(await focused(button(page, '改名：新的名字')), true);
}));

test('T70、T71 刪除：從清單消失，出現復原 5 秒；按了就回來，沒按的在最近刪除，可以移回', () => withHome({}, async (home) => {
  const [a, b] = [past(home, '黑洞'), past(home, '彩虹')];
  const page = await home.page();
  const undo = button(page, '復原');
  await row(page, '黑洞').hover();
  await button(page, '刪除：黑洞').click();
  await page.getByText('已刪除「黑洞」').waitFor();
  assert.equal(await row(page, '黑洞').count(), 0);
  assert.deepEqual(await ids(home, '?trash=1'), [a.id]);
  await undo.click();
  await row(page, '黑洞').waitFor();
  await undo.waitFor({ state: 'detached' });
  assert.deepEqual([(await ids(home)).sort(), await ids(home, '?trash=1')], [[a.id, b.id].sort(), []]);

  await row(page, '彩虹').hover();
  await button(page, '刪除：彩虹').click();
  await undo.waitFor();
  const shown = Date.now();
  await undo.waitFor({ state: 'detached' });
  assert.ok(Date.now() - shown > 3500 && Date.now() - shown < 6500, `${Date.now() - shown} 毫秒`);
  await page.reload();
  await row(page, '黑洞').waitFor();
  assert.equal(await undo.count(), 0, '早就刪掉的不再問');
  await button(page, '最近刪除').press('Enter');
  await row(page, '彩虹').getByText('今天刪除').waitFor();
  assert.equal(await row(page, '黑洞').count(), 0);
  await button(page, '移回：彩虹').press('Enter');
  await records(page).getByText('沒有刪除的課').waitFor();
  assert.equal(await page.evaluate(() => document.activeElement !== document.body), true, '焦點沒有掉');
  await button(page, '回課程紀錄').click();
  await row(page, '彩虹').waitFor();
}));

test('T70b 沒刪成、沒復原成時說明原因，課還在；再按一次就好', () => withHome({}, async (home) => {
  const { id } = past(home, '黑洞');
    const page = await home.page();
    const fails = (method) =>
      page.route('**/api/lessons/**', (route) => (route.request().method() === method ? route.abort() : route.continue()));
    await fails('DELETE');
    await button(page, '刪除：黑洞').press('Enter');
    await row(page, '黑洞').getByText('連不到白板家教').waitFor();
    assert.deepEqual(await ids(home), [id]);
    await page.unrouteAll();
    await fails('POST');
    await button(page, '刪除：黑洞').press('Enter');
    await button(page, '復原').click();
    await page.getByText('連不到白板家教').waitFor();
    await page.waitForTimeout(5500);
    await page.unrouteAll();
    await button(page, '復原').click(); // 過了 5 秒還看得到原因，也還能再按
    await row(page, '黑洞').waitFor();
  }));

test('T70c 刪除正在寫的課：等老師停下來時寫著刪除中；備課頁取消的課回到首頁也能復原', async () => {
  const hold = gate();
  await withHome(
    {
      teacher: {
        async plan(call) {
          await call.closed;
          hold.open();
        },
      },
    },
    async (home) => {
      const [first, second] = [await home.start('季風'), await home.start('極地')];
      await until(() => home.teacher.of('plan').length === 2, '備課中');
      const page = await home.page();
      let release;
      await page.route(`**/api/lessons/*`, async (route) => {
        await new Promise((r) => (release = r));
        await route.continue();
      });
      await button(page, '刪除：季風').press('Enter');
      await row(page, '季風').getByText('刪除中…').waitFor();
      await button(page, '刪除：季風').press('Enter');
      release();
      await page.getByText('已刪除「季風」').waitFor();
      await page.unrouteAll();
      await page.goto(new URL(`/lessons/${second}`, home.base).href);
      await button(page, '取消這堂課').click();
      await page.getByText('已刪除「極地」').waitFor();
      await button(page, '復原').click();
      await row(page, '極地').getByText('沒準備好').waitFor();
      assert.deepEqual([await ids(home), await ids(home, '?trash=1')], [[second], [first]]);
    },
  );
});

test('T94 只用鍵盤刪除：焦點直接在復原上，停在上面時不會收起；離開才收起；搜尋中改名、那一列不見時焦點也沒有掉', () => withHome({}, async (home) => {
  for (const t of ['黑洞', '彩虹', '季風']) past(home, t);
  const page = await home.page();
  const undo = button(page, '復原');
  await button(page, '刪除：黑洞').press('Enter');
  await undo.waitFor();
  await until(() => focused(undo), '焦點在復原上');
  await page.waitForTimeout(5500);
  await page.keyboard.press('Enter');
  await row(page, '黑洞').waitFor();
  await until(() => focused(button(page, '收起課程紀錄')), '復原後焦點有地方去');
  await button(page, '刪除：黑洞').press('Space');
  await until(() => focused(undo), '焦點在復原上');
  await page.waitForTimeout(5500);
  await page.keyboard.press('Tab');
  await undo.waitFor({ state: 'detached' });

  await records(page).getByRole('searchbox').fill('彩');
  await button(page, '改名：彩虹').press('Enter');
  await page.getByRole('textbox', { name: '課名' }).fill('霓');
  await page.keyboard.press('Enter');
  await records(page).getByText('找不到這堂課').waitFor();
  await dialog(page, '改課名').waitFor({ state: 'detached' });
  await until(() => page.evaluate(() => document.activeElement !== document.body), '焦點沒有掉');
}));

test('T67 正在終端機上課的課沒有改名和刪除；剛剛才在終端機打開的，按了會說明', () => withHome({}, async (home) => {
  const { dir, id } = past(home, '黑洞');
  const page = await home.page();
  await button(page, '刪除：黑洞').waitFor({ state: 'attached' });
  await page.route('**/api/lessons', (route) => route.abort()); // 清單還是舊的樣子
  const server = await startServer(home.h, dir);
  try {
    await button(page, '刪除：黑洞').press('Enter');
    await row(page, '黑洞').getByText('正在終端機上課，下課後才能改名或刪除').waitFor();
    assert.deepEqual(await ids(home), [id]);
    await page.unrouteAll();
    await page.reload();
    await row(page, '黑洞').getByRole('link', { name: '正在終端機上課' }).waitFor();
    assert.equal(await records(page).getByRole('button', { name: /黑洞/ }).count(), 0);
  } finally {
    await server.stop();
  }
}));

test('T103 永久刪除要先確認：連按 Enter 不會刪掉，確認之後資料夾不存在', () => withHome({}, async (home) => {
  const { id } = past(home, '黑洞');
  await home.api('DELETE', `/api/lessons/${id}`);
  const folder = path.join(home.h.home, 'trash', id);
  const page = await home.page();
  await button(page, '打開課程紀錄').click();
  await button(page, '最近刪除').click();
  const purge = button(page, '永久刪除：黑洞');
  const asking = dialog(page, '永久刪除這堂課？');
  await purge.press('Enter');
  await asking.getByText('救不回來').waitFor();
  const titleStyle = (d) => d.getByRole('heading').evaluate((h) => { const s = getComputedStyle(h); return [s.font, s.color, s.padding]; });
  const purgeTitle = await titleStyle(asking);
  await page.keyboard.press('Enter');
  await asking.waitFor({ state: 'detached' });
  await button(page, '附網址').click();
  assert.deepEqual(purgeTitle, await titleStyle(dialog(page, '附網址')), '標題跟其他對話框一樣，沒有吃到紀錄欄的樣式');
  await page.keyboard.press('Escape');
  await purge.focus();
  await purge.press('Enter');
  await page.keyboard.press('Enter');
  assert.ok(fs.existsSync(folder));
  assert.equal(await focused(purge), true);
  await purge.press('Enter');
  await asking.getByRole('button', { name: '永久刪除' }).click();
  await records(page).getByText('沒有刪除的課').waitFor();
  assert.ok(!fs.existsSync(folder));
  assert.equal(await page.evaluate(() => document.activeElement !== document.body), true, '焦點沒有掉');
}));

test('T93 寬 390：改名、刪除、復原、最近刪除都按得到；對話框按 Esc 只收起對話框', () => withHome({}, async (home) => {
  past(home, '一個名字非常非常長的課，長到一行放不下，還有 averyveryveryverylongwordwithoutanybreaks');
  const page = await home.page('/', { width: 390, height: 720 });
  await button(page, '打開課程紀錄').click();
  await row(page, '一個名字').hover();
  await records(page).getByRole('button', { name: /^改名/ }).click();
  await dialog(page, '改課名').waitFor();
  await page.keyboard.press('Escape');
  await dialog(page, '改課名').waitFor({ state: 'detached' });
  assert.equal(await records(page).isVisible(), true);
  await row(page, '一個名字').hover();
  await records(page).getByRole('button', { name: /^刪除/ }).click();
  const box = await button(page, '復原').boundingBox();
  assert.ok(box.x >= 0 && box.x + box.width <= 390, JSON.stringify(box));
  await button(page, '最近刪除').click({ trial: true });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await button(page, '復原').click();
  await row(page, '一個名字').waitFor();
}));
