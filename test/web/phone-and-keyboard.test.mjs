// 手機寬度與只用鍵盤：T93、T94。首頁、紀錄欄與上課頁上方的按鈕另外在 home/start、home/records、classroom/web-check。
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { choices, question, say, VALID_BLUEPRINT, write } from '../helpers.mjs';
import { closeBrowser, contract, withHome } from '../home-helpers.mjs';
import { gate, until } from '../fake-teacher.mjs';
import { modelButton, modelMenu, modelRow, openSettings } from '../model-menu.mjs';

after(closeBrowser);

const button = (page, name) => page.getByRole('button', { name });
const PHONE = { width: 390, height: 844 };
const focused = (locator) => locator.evaluate((e) => e === document.activeElement);

/** scope 裡看得到的按鈕、連結、欄位，都要在畫面寬度內，而且按下去按到的是它自己。 */
async function assertUsable(page, scope, where) {
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${where}：頁面左右溢出`);
  assert.ok(await scope.evaluate((e) => e.scrollWidth <= e.clientWidth), `${where}：裡面左右溢出`);
  const { count, bad } = await scope.evaluate((root) => {
    const all = [...root.querySelectorAll('a, button, input, textarea, select')].filter((e) =>
      e.checkVisibility({ visibilityProperty: true }),
    );
    const wrong = all.filter((e) => {
      e.scrollIntoView({ block: 'center' });
      const r = e.getBoundingClientRect();
      const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return r.left < 0 || r.right > window.innerWidth || r.top < 0 || r.bottom > window.innerHeight + 0.5 || !(e === at || e.contains(at));
    });
    return { count: all.length, bad: wrong.map((e) => e.outerHTML.slice(0, 90)) };
  });
  assert.ok(count > 0, `${where}：有東西可以按`);
  assert.deepEqual(bad, [], where);
}

/** 一直按 Tab 走到這個東西上。 */
async function tabTo(page, locator, what) {
  await locator.waitFor(); // 還沒出現就開始按的話，按完了它才來
  for (let i = 0; i < 60; i++) {
    if (await focused(locator)) return;
    await page.keyboard.press('Tab');
  }
  assert.fail(`按 Tab 走不到：${what}`);
}

contract('T93 寬 390：模型選單、老師設定的三種來源、選老師、自訂老師、附網址的對話框都不左右溢出，按鈕按得到', () => withHome({ agents: ['claude', 'codex', 'agy'] }, async (home) => {
  await home.api('POST', '/api/teachers', {
    kind: 'command',
    name: '名字很長很長很長的老師averyverylongnamewithoutbreaks',
    command: '/bin/echo',
    args: [],
    folders: [],
  });
  const page = await home.page('/', PHONE);
  await modelButton(page).click();
  await modelRow(page, 'Small').waitFor();
  await assertUsable(page, modelMenu(page), '模型選單');
  await page.keyboard.press('Escape');
  const settings = await openSettings(page);
  for (const kind of ['電腦上的 agent', '自己填指令', '模型 API']) {
    await button(settings, kind).click();
    await assertUsable(page, settings, kind);
  }
  await page.keyboard.press('Escape');
  for (const [open, title] of [[/^換老師：/, '選老師'], ['附網址', '附網址']]) {
    await button(page, open).click();
    await assertUsable(page, page.getByRole('dialog', { name: title }), title);
    if (title === '選老師') {
      await button(page, '＋ 自訂老師').click();
      await assertUsable(page, page.getByRole('dialog', { name: '自訂老師' }), '自訂老師');
      await page.keyboard.press('Escape');
    }
    await page.keyboard.press('Escape');
  }
}));

test('T93 寬 390：備課、停著、作答、請學習者寫、換老師、上完的畫面都不左右溢出，按鈕互不蓋住', async () => {
  const planning = gate();
  let n = 0;
  await withHome({ teacher: {
    async plan(call) { await planning.wait(); call.say(VALID_BLUEPRINT); },
    turn(call) {
      n += 1;
      call.commands(
        n === 1
          ? [
            say('看完這題再選'),
            question('q', '<p>題目</p>', 'board', '白板'),
            choices(['第一個選項，字比較多，在手機上會折成兩行', '第二個選項', '第三個選項'], 'quiz'),
          ]
          : [
            say('換你寫'),
            question('w', '<p>再一題</p>', 'board'),
            { ...choices(['先給我提示', '帶我看題目'], 'write'), task: '寫出你算到哪裡' },
          ],
      );
    },
  } }, async (home) => {
    const id = await home.start('一個名字非常非常長的課 averyveryveryverylongwordwithoutanybreaks');
    const page = await home.page(`/lessons/${id}`, PHONE);
    await button(page, '取消這堂課').waitFor();
    await assertUsable(page, page.locator('body'), '備課');
    planning.open();
    await button(page, /第二個選項/).waitFor();
    await assertUsable(page, page.locator('body'), '作答');
    const dock = await page.locator('.wb-dock').boundingBox();
    assert.ok(dock.width >= 350, `底部面板用到整個寬度：${dock.width}`);
    await button(page, /第二個選項/).click();
    await page.getByRole('textbox', { name: '寫出你算到哪裡' }).waitFor();
    await assertUsable(page, page.locator('body'), '請學習者寫');
    await button(page, /^打開側欄/).click();
    await modelButton(page).click();
    await modelRow(page, 'Small').waitFor();
    await assertUsable(page, modelMenu(page), '換模型');
    await page.keyboard.press('Escape');
    await button(page, /^收起側欄/).click();
    await page.reload();
    await button(page, '繼續上課').waitFor();
    await assertUsable(page, page.locator('body'), '停著');
    await button(page, '繼續上課').click();
    await button(page, '結束課程').click();
    await home.whenStatus(id, 'done');
    await button(page, '再繼續上').waitFor();
    await assertUsable(page, page.locator('body'), '上完');
  });
});

test('T93 寬 390 的上課頁：上面只有一排，其他收進側欄與「⋯」都按得到；沒有上網查證的警告在側欄按鈕上看得出來', () =>
  withHome({}, async (home) => {
    const id = await home.start('季風');
    await home.whenStatus(id, 'ready');
    const page = await home.page(`/lessons/${id}`, PHONE);
    await button(page, '繼續上課').click();
    await button(page, /換個例子/).waitFor();
    const side = button(page, '打開側欄：這堂課沒有上網查證');
    const bars = await page.locator('.wb-top-left, .wb-top-right').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().bottom));
    assert.ok(Math.max(...bars) <= 60, `上面只有一排：${bars}`);
    assert.equal(await side.evaluate((e) => getComputedStyle(e, '::after').content), '"!"', '看得到記號');
    assert.equal(await modelButton(page).isVisible(), false, '模型先收著');
    for (const name of ['從頭重播', '教案', '放大']) assert.equal(await button(page, name).count(), 0, `${name} 先收著`);
    await button(page, '⋯').click();
    for (const name of ['縮小', '放大', '教案']) await button(page, name).click({ trial: true });
    await assertUsable(page, page.locator('.wb-more-menu'), '「⋯」選單');
    await side.click();
    await modelButton(page).click({ trial: true });
    await button(page, '從頭重播').click({ trial: true });
    await page.getByText('這堂課沒有上網查證', { exact: true }).waitFor();
    await assertUsable(page, page.locator('.wb-side'), '側欄');
    await page.locator('.wb-toc-list button').first().click();
    await page.locator('.wb-side').waitFor({ state: 'hidden' }); // 跳過去之後不蓋住那塊白板
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.locator('.wb-side').getByText('這堂課沒有上網查證', { exact: true }).waitFor();
    await button(page, '從頭重播').click({ trial: true }); // 變寬就照寬螢幕的樣子，側欄打開
  }));

test('T93 寬 390 的上課頁：一欄板書整個放進畫面寬度；學習者自己縮放之後，下一回合照他的', async () => {
  let n = 0;
  await withHome(
    {
      teacher: {
        turn: (call) => {
          n += 1;
          call.commands([
            say('看'),
            write(`t${n}`, '<p>這一行板書寫得很長，長到會用滿一整欄的寬度，看左右有沒有被切掉</p>', `s${n}`, `第 ${n} 塊`),
            choices(),
          ]);
        },
      },
    },
    async (home) => {
      const id = await home.start('季風');
      await home.whenStatus(id, 'ready');
      const page = await home.page(`/lessons/${id}`, PHONE);
      await button(page, '繼續上課').click();
      await button(page, /換個例子/).waitFor();
      const board = async () => {
        await page.waitForTimeout(1200); // 鏡頭移完
        return page.locator('.wb-item').last().boundingBox();
      };
      const first = await board();
      assert.ok(first.x >= 0 && first.x + first.width <= PHONE.width, JSON.stringify(first));
      assert.ok(first.width >= 350, `剛好放進，不多縮：${first.width}`);
      await button(page, '⋯').click();
      await button(page, '放大').click();
      const zoomed = await page.locator('.wb-zoom-pct').innerText();
      await button(page, /換個例子/).click();
      await until(async () => (await page.locator('.wb-item').count()) === 2, '第 2 回合');
      const second = await board();
      assert.equal(await page.locator('.wb-zoom-pct').textContent(), zoomed);
      assert.ok(Math.abs(second.width / first.width - 1.2) < 0.02, `照學習者的縮放：${second.width / first.width}`);
    },
  );
});

test('T93 寬 390、視窗矮、作答框寫到很長：「⋯」選單在作答面板上面，每一項都按得到；點進或用鍵盤走進作答框就收起', () => withHome({
  teacher: {
    turn: (call) =>
      call.commands([
        say('換你寫'),
        question('w', '<p>題目</p>', 'board', '白板'),
        { ...choices(['先給我提示', '帶我看題目'], 'write'), task: '寫出你算到哪裡' },
      ]),
  },
}, async (home) => {
  const id = await home.start('季風');
  await home.whenStatus(id, 'ready');
  const page = await home.page(`/lessons/${id}`, { width: 390, height: 520 });
  await button(page, '繼續上課').click();
  const box = page.getByRole('textbox', { name: '寫出你算到哪裡' });
  await box.fill(Array.from({ length: 12 }, (_, i) => `第 ${i} 行`).join('\n'));
  const menu = page.locator('.wb-more-menu');
  await button(page, '⋯').click();
  await assertUsable(page, menu, '「⋯」選單');
  await box.focus();
  await menu.waitFor({ state: 'hidden' });
  await page.setViewportSize(PHONE); // 夠高時選單沒有蓋住整個框，點得到
  await button(page, '⋯').click();
  await menu.waitFor();
  await box.click({ x: 20, y: 150 });
  await menu.waitFor({ state: 'hidden' });
}));

contract('T94 只用鍵盤：選老師、換模型、開課、作答、看教案；對話框按 Esc 收起，焦點回到原本的按鈕', () => withHome({ agents: ['claude', 'codex'] }, async (home) => {
  const page = await home.page('/');
  const tutor = button(page, /^換老師：/);
  await tutor.waitFor();
  const before = await tutor.getAttribute('aria-label');
  await tabTo(page, tutor, '換老師');
  await page.keyboard.press('Enter');
  const tutors = page.getByRole('dialog', { name: '選老師' });
  await tutors.waitFor();
  await page.keyboard.press('Escape');
  await tutors.waitFor({ state: 'detached' });
  assert.ok(await focused(tutor), 'Esc 之後焦點回到換老師');
  await page.keyboard.press('Space');
  const other = tutors.locator('button[aria-pressed="false"]').first();
  await tabTo(page, other, '另一位老師');
  await page.keyboard.press('Space');
  await tutors.waitFor({ state: 'detached' });
  await until(async () => (await tutor.getAttribute('aria-label')) !== before, '換了老師');
  assert.ok(await focused(tutor), '選好之後焦點回到換老師');

  const ai = modelButton(page);
  await tabTo(page, ai, '換模型');
  await page.keyboard.press('Enter');
  await modelMenu(page).waitFor();
  await page.keyboard.type('one');
  await modelRow(page, 'Code One').waitFor();
  await page.keyboard.press('Enter');
  await ai.filter({ hasText: 'Code One' }).waitFor();
  await page.keyboard.press('ArrowDown');
  assert.ok(await focused(modelRow(page, 'Code One')), '方向鍵走到清單');
  await page.keyboard.press('Escape');
  await modelMenu(page).waitFor({ state: 'detached' });
  assert.ok(await focused(ai), 'Esc 之後焦點回到換模型');

  await page.keyboard.press('Enter');
  await tabTo(page, button(modelMenu(page), /^老師設定/), '設定鈕');
  await page.keyboard.press('Enter');
  const settings = page.getByRole('dialog', { name: '老師用什麼跑？' });
  await tabTo(page, button(settings, /^Claude Code/), 'Claude Code');
  await page.keyboard.press('Space');
  await tabTo(page, button(settings, '用這個'), '用這個');
  await page.keyboard.press('Enter');
  await settings.waitFor({ state: 'detached' });
  await ai.filter({ hasText: 'Big' }).waitFor();
  assert.ok(await focused(ai), '換好之後焦點回到換模型');

  await page.keyboard.press('Shift+Tab');
  await tabTo(page, page.getByRole('textbox', { name: '想學什麼' }), '輸入框');
  await page.keyboard.type('season');
  await page.keyboard.press('Enter');
  await page.waitForURL('**/lessons/**');

  const choice = button(page, /換個例子/);
  await choice.waitFor();
  await tabTo(page, button(page, '教案'), '教案');
  await page.keyboard.press('Enter');
  const plan = page.getByRole('dialog', { name: '教案' });
  await plan.waitFor();
  assert.ok(await focused(button(plan, '關閉')), '焦點移進教案');
  await page.keyboard.press('Escape');
  await plan.waitFor({ state: 'hidden' });
  assert.ok(await focused(button(page, '教案')), 'Esc 之後焦點回到教案按鈕');
  await tabTo(page, choice, '選項');
  await page.keyboard.press('Space');
  await until(() => home.teacher.of('turn').length === 2, '空白鍵選了選項');
}));
