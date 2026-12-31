// 首頁版面：目的、課程紀錄欄、搜尋、接著上、各種寬度：N1、N4、N5、N8、N9。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import { newLesson, sendTurn } from '../../helpers.mjs';
import { startServer } from '../../server-helpers.mjs';
import { closeBrowser, withHome } from '../../home-helpers.mjs';
import { gate, plainTurn, until } from '../../fake-teacher.mjs';

after(closeBrowser);

const topic = (page) => page.getByRole('textbox', { name: '想學什麼' });
const heading = (page, name) => page.getByRole('heading', { level: 1, name });
const records = (page) => page.getByRole('complementary', { name: '課程紀錄' });
const find = (page) => page.getByRole('searchbox', { name: '找以前的課' });
const titles = (page) =>
  records(page)
    .getByRole('listitem')
    .getByRole('link')
    .evaluateAll((els) => els.map((e) => e.querySelector('b')?.textContent ?? '').filter(Boolean));

const DAY = 86_400_000;
/** 放一堂上到第 turns 回合的課，最後一次動是 days 天前。 */
function past(home, title, days, { turns = 1, done = false } = {}) {
  const dir = newLesson(home.h, title);
  for (let n = 1; n <= turns; n++) sendTurn(home.h, dir, plainTurn(n));
  if (done) home.h.run(['end', dir]);
  const at = new Date(Date.now() - days * DAY).toISOString();
  const head = path.join(dir, 'lesson.json');
  fs.writeFileSync(head, JSON.stringify({ ...JSON.parse(fs.readFileSync(head, 'utf8')), createdAt: at }));
  const log = path.join(dir, 'events.jsonl');
  fs.writeFileSync(
    log,
    fs
      .readFileSync(log, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((l) => `${JSON.stringify({ ...JSON.parse(l), timestamp: at })}\n`)
      .join(''),
  );
  return { dir, id: path.basename(dir) };
}

test('N1 換目的：標題、提示、補充問題跟著換，打的字留著；只用鍵盤也能換，選好的送得出去', () => withHome({}, async (home) => {
  const page = await home.page();
  await heading(page, '今天想弄懂什麼？').waitFor();
  assert.equal(await topic(page).getAttribute('placeholder'), '例如：為什麼快取會讓網站變快？');
  assert.equal(await page.getByRole('radio', { name: '今天' }).count(), 0, '弄懂觀念沒有補充問題');
  await topic(page).fill('TCP 期末考');
  await page.getByRole('radio', { name: '準備考試' }).click();
  await heading(page, '這次要考什麼？').waitFor();
  assert.equal(await topic(page).inputValue(), 'TCP 期末考');
  await page.getByText('老師先出幾題找出弱點，再補你不熟的。').waitFor();
  assert.deepEqual(
    await page
      .getByRole('radiogroup', { name: '什麼時候考' })
      .getByRole('radio')
      .evaluateAll((els) => els.map((e) => e.labels[0].textContent)),
    ['今天', '明天', '這週', '還有一陣子'],
  );

  await page.keyboard.press('ArrowRight');
  await heading(page, '卡在哪一題？').waitFor();
  await page.keyboard.press('ArrowLeft');
  await heading(page, '這次要考什麼？').waitFor();
  assert.equal(await topic(page).inputValue(), 'TCP 期末考');
  await page.keyboard.press('Tab');
  assert.equal(await topic(page).evaluate((e) => e === document.activeElement), true);
  await page.keyboard.press('Tab');
  await page.keyboard.press('Space');
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.getByRole('radio', { name: '明天' }).isChecked(), true);
  await topic(page).press('Enter');
  const plan = await until(() => home.teacher.of('plan')[0], '開始備課');
  assert.match(plan.prompt, /模式：備考（exam）\n什麼時候考：明天/);
}));

test('N1b 輸入法選字中按 Enter 不會開課；Shift+Enter 換行', () => withHome({}, async (home) => {
  const page = await home.page();
  await topic(page).fill('天');
  await topic(page).dispatchEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true });
  await topic(page).press('Shift+Enter');
  await topic(page).pressSequentially('空');
  assert.equal(await topic(page).inputValue(), '天\n空');
  assert.deepEqual((await home.api('GET', '/api/lessons')).json.lessons, []);
}));

test('N4 紀錄欄：收合後重新整理還是收合；窄螢幕預設收起、蓋在上面，按 Esc 或旁邊收起，焦點回到按鈕', () => withHome({}, async (home) => {
  past(home, '黑洞', 0);
  const page = await home.page();
  await records(page).getByText('黑洞').waitFor();
  await page.getByRole('button', { name: '收起課程紀錄' }).click();
  await records(page).waitFor({ state: 'hidden' });
  await page.reload();
  const toggle = page.getByRole('button', { name: '打開課程紀錄' });
  await toggle.waitFor();
  await page.getByRole('link', { name: '接著上 黑洞' }).waitFor(); // 課程讀到了
  assert.equal(await records(page).count(), 0);
  await toggle.click();
  await records(page).getByText('黑洞').waitFor();
  await page.reload();
  await records(page).getByText('黑洞').waitFor();

  await page.setViewportSize({ width: 390, height: 800 });
  await toggle.waitFor();
  await records(page).waitFor({ state: 'hidden' }); // 寬螢幕開著，換到窄螢幕也先收起
  const focused = () => toggle.evaluate((e) => e === document.activeElement);
  const mainAt = await page.locator('main').boundingBox();
  await toggle.click();
  await records(page).getByText('黑洞').waitFor();
  assert.deepEqual(await page.locator('main').boundingBox(), mainAt, '蓋在上面，不推開首頁');
  await find(page).focus();
  await page.keyboard.press('Escape');
  await records(page).waitFor({ state: 'hidden' });
  assert.equal(await focused(), true);
  await toggle.click();
  await records(page).getByText('黑洞').waitFor();
  await page.mouse.click(370, 400);
  await records(page).waitFor({ state: 'hidden' });
  assert.equal(await focused(), true);
  await page.setViewportSize({ width: 1400, height: 800 });
  await records(page).getByText('黑洞').waitFor(); // 窄螢幕收起不算改了選擇
}));

test('N5 搜尋：不分大小寫與全形半形；選字中也只剩符合的，注音還沒選字時不會說找不到；沒有符合時說明', () => withHome({}, async (home) => {
  for (const t of ['Redis 為什麼快？', '天空為什麼是藍色', '黑洞']) past(home, t, 0);
    const page = await home.page();
    await until(async () => (await titles(page)).length === 3, '三堂課');
    await find(page).fill('ｒｅｄｉｓ');
    await until(async () => (await titles(page)).join() === 'Redis 為什麼快？', '只剩 Redis');
    await find(page).fill('');
    const ime = await page.context().newCDPSession(page);
    const compose = (text) => ime.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
    await compose('ㄊㄧㄢ');
    await page.waitForTimeout(150);
    assert.equal((await titles(page)).length, 3);
    await compose('天空');
    await until(async () => (await titles(page)).join() === '天空為什麼是藍色', '選字中就只剩符合的');
    await ime.send('Input.insertText', { text: '天空' });
    await until(async () => (await titles(page)).join() === '天空為什麼是藍色', '選好字');
    assert.equal(await find(page).inputValue(), '天空');
    await find(page).fill('火山');
    await records(page).getByText('找不到這堂課').waitFor();
    assert.deepEqual(await titles(page), []);
  }));

test('N8 依今天、近 7 天、更早分組，沒上完的標出停在哪裡；接著上是最近沒上完的那一堂；正在終端機上課的有標示與說明頁入口', () =>
  withHome({}, async (home) => {
    past(home, '更早的課', 30, { done: true });
    past(home, '前天的課', 2, { turns: 3 });
    past(home, '昨天的課', 1, { turns: 2 });
    past(home, '今天上完的課', 0, { done: true });
    const terminal = past(home, '終端機的課', 0);
    const server = await startServer(home.h, terminal.dir);
    try {
      const page = await home.page();
      const row = (title) => records(page).getByRole('listitem').filter({ hasText: title });
      await row('更早的課').waitFor();
      const group = (name) =>
        records(page)
          .getByRole('list', { name })
          .getByRole('listitem')
          .evaluateAll((els) => els.map((e) => e.querySelector('b').textContent));
      assert.deepEqual((await group('今天')).sort(), ['今天上完的課', '終端機的課'].sort());
      assert.deepEqual(await group('近 7 天'), ['昨天的課', '前天的課']);
      assert.deepEqual(await group('更早'), ['更早的課']);
      assert.match(await row('昨天的課').innerText(), /昨天，停在第 2 回合/);
      assert.match(await row('前天的課').innerText(), /2 天前，停在第 3 回合/);
      assert.match(await row('更早的課').innerText(), /\d+ 月 \d+ 日，上完了/);
      assert.equal(
        await row('終端機的課').getByRole('link', { name: '終端機的課' }).getAttribute('href'),
        `http://localhost:${server.port}/`,
      );
      await page.getByRole('link', { name: '接著上 昨天的課' }).waitFor();
      assert.equal(await page.getByText('第一次來？').count(), 0);
      await row('終端機的課').getByRole('link', { name: '正在終端機上課' }).click();
      await page.getByRole('heading', { name: '正在終端機上課' }).waitFor();
      await page.goBack();
      await page.getByRole('link', { name: '接著上 昨天的課' }).click();
      await page.getByRole('button', { name: '繼續上課' }).waitFor();
    } finally {
      await server.stop();
    }
  }));

  test('N8b 開新課：清掉打到一半的字，直接可以打', () =>
    withHome({}, async (home) => {
      past(home, '黑洞', 0);
      const page = await home.page();
      await topic(page).fill('打到一半');
      await records(page).getByRole('button', { name: '開新課' }).click();
      assert.equal(await topic(page).inputValue(), '');
      assert.equal(await topic(page).evaluate((e) => e === document.activeElement), true);

await page.setViewportSize({ width: 390, height: 800 });
await page.getByRole('button', { name: '打開課程紀錄' }).click();
await records(page).getByRole('button', { name: '開新課' }).click();
await records(page).waitFor({ state: 'hidden' });
assert.equal(await topic(page).evaluate((e) => e === document.activeElement), true, '窄螢幕收起紀錄欄之後也一樣');
}));

test('N8c 老師正在寫的課也標出上到哪裡，「接著上」找得到', async () => {
  const hold = gate();
  await withHome({ teacher: { async turn(call) { call.commands(plainTurn(1).slice(0, 2)); await hold.wait(); } } }, async (home) => {
    await home.start('季風');
    const page = await home.page();
    await records(page).getByText('老師正在寫，上到第 1 回合').waitFor();
    await page.getByRole('link', { name: '接著上 季風' }).waitFor();
    hold.open();
    await records(page).getByText('停在第 1 回合').waitFor();
  });
});

test('N9 寬 360、390、1280、1440：不左右溢出，每個按鈕都按得到', () => withHome({}, async (home) => {
  past(home, '一個名字非常非常長的課，長到一行放不下，還有 averyveryveryverylongwordwithoutanybreaks', 0);
  for (const width of [360, 390, 1280, 1440]) {
    const page = await home.page('/', { width, height: 720 });
    await page.getByRole('link', { name: /^接著上/ }).waitFor();
    for (const goal of ['弄懂觀念', '準備考試', '解一道題']) {
      await page.getByRole('radio', { name: goal }).click();
      await topic(page).fill('題目');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${width} ${goal}`);
      const hidden = await page.locator('main').evaluate((main) => [...main.querySelectorAll('a, button, input, textarea')].filter((e) => {
        e.scrollIntoView({ block: 'center' });
        const r = e.getBoundingClientRect();
        const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return r.left < 0 || r.right > window.innerWidth || !(e === at || e.contains(at));
      }).map((e) => e.outerHTML.slice(0, 80)));
      assert.deepEqual(hidden, [], `${width} ${goal}`);
    }
    if (width < 861) await page.getByRole('button', { name: '打開課程紀錄' }).click();
    await records(page).getByRole('listitem').waitFor();
    await find(page).click({ trial: true });
    await records(page).getByRole('listitem').getByRole('link').click({ trial: true });
    const box = await records(page).boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= width, `${width} 紀錄欄`);
  }
}));
