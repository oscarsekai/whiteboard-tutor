// 首頁開課、備課畫面、第一回合：T7–T10、T20、T21、T23、T37、T54。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import { choices, commands, events, say, VALID_BLUEPRINT, write } from '../helpers.mjs';
import { closeBrowser, openUpdates, withHome } from '../home-helpers.mjs';
import { gate, plainTurn, until } from '../fake-teacher.mjs';

after(closeBrowser);

const topic = (page) => page.getByRole('textbox', { name: '想學什麼' });
const startButton = (page) => page.getByRole('button', { name: '開始上課' });
const item = (page, id) => page.locator(`[data-id="${id}"]`);
const step = (page) => page.locator('[aria-current="step"]').innerText();
const seen = (home, id, n) => until(async () => (await home.lesson(id)).seen === n, `看到第 ${n} 條`);

test('T7、T54 還沒有課時顯示三個範例主題，點了填進輸入框；空白時不能開始', () => withHome({}, async (home) => {
  const page = await home.page();
  assert.equal(await startButton(page).isDisabled(), true);
  await topic(page).fill('   \n ');
  assert.equal(await startButton(page).isDisabled(), true);
  const examples = page.locator('section', { hasText: '第一次來？' }).getByRole('listitem');
  await examples.first().waitFor();
  assert.equal(await examples.count(), 3);
  const text = await examples.nth(1).innerText();
  await examples.nth(1).getByRole('button').click();
  assert.equal(await topic(page).inputValue(), text);
  assert.equal(await startButton(page).isDisabled(), false);
  assert.equal((await home.api('POST', '/api/lessons', { topic: '  ', mode: 'topic' })).json.error.code, 'empty');
  assert.equal((await home.api('GET', '/api/lessons')).json.lessons.length, 0);
}));

test('T8、T9、T10 開課立刻進備課畫面並出現在紀錄裡；老師收到模式與口吻；口吻會記住', async () => {
  const hold = gate();
  await withHome({ teacher: { async plan(call) { await hold.wait(); call.say(VALID_BLUEPRINT); } } }, async (home) => {
    const page = await home.page('/', { fast: false });
    await page.getByRole('radio', { name: '準備考試' }).click();
    await page.getByRole('button', { name: /^換老師：/ }).click();
    const dialog = page.getByRole('dialog', { name: '選老師' });
    await dialog.getByRole('button', { name: /廚師/ }).click();
    await dialog.waitFor({ state: 'detached' });
    await page.getByRole('button', { name: /廚師/ }).waitFor();
    await topic(page).fill('TCP 期末考');
    await startButton(page).click();
    await page.getByRole('heading', { name: '廚師正在備課' }).waitFor({ timeout: 2000 });
    const [{ id, status, title }] = (await home.api('GET', '/api/lessons')).json.lessons;
    assert.deepEqual([status, title], ['preparing', 'TCP 期末考']);
    assert.equal(new URL(page.url()).pathname, `/lessons/${encodeURIComponent(id)}`);
    const plan = await until(() => home.teacher.of('plan')[0], '老師開始寫教案');
    assert.match(plan.prompt, /模式：備考（exam）/);
    assert.match(plan.prompt, /這堂課的老師：chef（廚師/);
    assert.match(plan.prompt, /學習者想學的：TCP 期末考/);

    await page.getByRole('link', { name: '← 首頁' }).click();
    await page.getByText('備課中').waitFor();
    await page.reload();
    await page.getByRole('button', { name: /廚師/ }).waitFor();
    hold.open();
    await home.whenStatus(id, 'ready');
    assert.equal((await home.lesson(id)).tutor, 'chef');
    assert.match(home.teacher.of('turn')[0].prompt, /這堂課的老師：chef（廚師/);
  });
});

test('T20 備課依序出現檢查老師與三個步驟，秒數一直增加；還沒收到教案不會跳到第 2 步', async () => {
  const [check, plan, planEnd, board] = [gate(), gate(), gate(), gate()];
  await withHome({
    teacher: {
      async check(call) { await check.wait(); return home0.teacher.defaults.check(call); },
      async plan(call) {
        call.event({ type: 'stream_event', event: { type: 'content_block_start', content_block: { type: 'server_tool_use' } } });
        call.say('我先查一下資料。\n');
        await plan.wait();
        call.say(VALID_BLUEPRINT.slice(0, 60));
        await planEnd.wait();
        call.say(VALID_BLUEPRINT.slice(60));
      },
      async turn(call) { await board.wait(); call.commands(plainTurn(1)); },
    },
  }, async (home) => {
    home0 = home;
    const id = await home.start('彩虹');
    const page = await home.page(`/lessons/${id}`);
    const seconds = async () => Number(/已經 (\d+) 秒/.exec(await page.locator('main').innerText())[1]);
    const names = () => page.getByRole('listitem').allInnerTexts();
    await until(async () => await step(page) === '檢查老師', '檢查老師');
    assert.deepEqual(await names(), ['檢查老師', '讀教材、查資料', '寫教案', '寫第一塊板書']);
    const early = await seconds();
    check.open();
    await until(async () => await step(page) === '讀教材、查資料', '第 1 步');
    await until(() => home.teacher.of('plan').length, '開始備課');
    await page.waitForTimeout(1200);
    assert.equal(await step(page), '讀教材、查資料', '只說了一句話、還沒有教案');
    assert.ok(await seconds() > early, '換步驟時秒數不歸零');
    plan.open();
    await until(async () => await step(page) === '寫教案', '第 2 步');
    planEnd.open();
    await until(async () => await step(page) === '寫第一塊板書', '第 3 步');
    board.open();
    await item(page, 't1').waitFor();

    // 測過了：下一堂課不再檢查
    const next = openUpdates(home, await home.start('彩虹第二堂'));
    await until(() => next.updates.some((u) => u.type === 'command'), '第二堂開始');
    next.close();
    assert.deepEqual(next.updates.filter((u) => u.lesson?.progress)
      .filter((u) => u.lesson.progress.checking || u.lesson.progress.step === 'check'), []);
  });
});

let home0;

test('T21 備課中回首頁，寫完再回來，按繼續上課從第一條開始播；答完接著下一回合', async () => {
  const hold = gate();
  await withHome({ teacher: { async plan(call) { await hold.wait(); call.say(VALID_BLUEPRINT); } } }, async (home) => {
    const page = await home.page();
    await topic(page).fill('黑洞');
    await startButton(page).click();
    await page.getByRole('heading', { name: '正在備課' }).waitFor();
    await page.getByRole('link', { name: '← 首頁' }).click();
    await page.getByRole('heading', { name: '今天想弄懂什麼？' }).waitFor();
    const [{ id }] = (await home.api('GET', '/api/lessons')).json.lessons;
    hold.open();
    await home.whenStatus(id, 'ready');
    assert.equal((await home.lesson(id)).seen, 0);

    await page.getByRole('link', { name: /^接著上 / }).click({ timeout: 8000 });
    const resume = page.getByRole('button', { name: '繼續上課' });
    await resume.waitFor();
    await page.waitForTimeout(300);
    assert.equal(await item(page, 't1').count(), 0, '還沒按之前不自動播');
    await resume.click();
    await until(async () => (await page.locator('.wb-transcript').innerText()) === '第 1 回合開始', '從第一句開始');
    await item(page, 't1').waitFor();
    const answer = page.locator('.wb-choice').first();
    await answer.waitFor({ timeout: 10_000 });
    await seen(home, id, 3);

    await answer.click();
    await item(page, 't2').waitFor();
    await page.locator('.wb-choice').first().waitFor({ timeout: 10_000 });
    const said = events(home.lessonDir(id)).filter((e) => e.name === 'learner_said');
    assert.deepEqual(said.map((e) => [e.type, e.text, e.forTurn]), [['choice', '繼續', 1]]);
    assert.match(home.teacher.of('turn')[1].prompt, /"text":"繼續"/);

    await page.locator('.wb-input input').fill('那白洞呢？');
    await page.locator('.wb-input input').press('Enter');
    await item(page, 't3').waitFor();
    assert.match(home.teacher.of('turn')[2].prompt, /那白洞呢？/);
    await seen(home, id, 9);
  });
});

test('T23 老師寫完第一條後停住，第一條已經播出來', async () => {
  const [hold, end] = [gate(), gate()];
  await withHome(
    { teacher: { async turn(call) { call.commands([write('one', '<p>先寫這塊</p>', 'board', '白板')]); await hold.wait();
      call.commands([choices()]); await end.wait(); } } }, async (home) => {
    const id = await home.start('潮汐');
    const page = await home.page(`/lessons/${id}`);
    await item(page, 'one').waitFor();
    await until(async () => await item(page, 'one').innerText() === '先寫這塊', '第一塊寫完');
    assert.equal((await home.lesson(id)).status, 'writing');
    assert.equal(await page.locator('.wb-choice').count(), 0);
    await until(async () => /老師繼續寫/.test(await page.locator('.wb-status').innerText()), '知道後面還有');
    hold.open();
    await until(() => commands(home.lessonDir(id)).length === 2, '選項寫好了');
    await page.waitForTimeout(400);
    assert.equal(await page.locator('.wb-choice').count(), 0, '老師還沒寫完這一回合，選項先不開放');
    assert.equal((await home.api('POST', `/api/lessons/${id}/events`, { kind: 'answer', turn: 1, optionIndex: 0 })).json.error.code,
      'bad_status');
    end.open();
    await page.locator('.wb-choice').first().click();
    await until(() => home.teacher.of('turn').length === 2, '選了就接下一回合');
  });
});

test('T37 重新整理上課頁：白板還原，新指令接著出現、不重複', async () => {
  const hold = gate();
  await withHome({ teacher: { async turn(call) {
    if (home0.teacher.of('turn').length > 1) return call.commands([write('c', '<p>第三塊</p>', 'board'), choices()]);
    call.commands([write('a', '<p>第一塊</p>', 'board', '白板'), say('講到這裡')]);
    await hold.wait();
    call.commands([write('b', '<p>第二塊</p>', 'board'), choices(['懂了', '再講一次'])]);
  } } }, async (home) => {
    home0 = home;
    const id = await home.start('板塊');
    const page = await home.page(`/lessons/${id}`);
    await item(page, 'a').waitFor();
    await seen(home, id, 2);
    await page.reload();
    await item(page, 'a').waitFor();
    assert.equal(await page.locator('.wb-transcript').innerText(), '講到這裡');
    assert.equal(await page.getByRole('button', { name: '繼續上課' }).count(), 0, '老師還在寫，直接接著播');
    hold.open();
    await item(page, 'b').waitFor();
    await page.locator('.wb-choice').first().waitFor();
    assert.deepEqual(await page.locator('.wb-item').evaluateAll((els) => els.map((e) => e.dataset.id)), ['a', 'b']);
    assert.deepEqual(await page.locator('.wb-choice-text').allInnerTexts(), ['懂了', '再講一次']);
    assert.equal(commands(home.lessonDir(id)).length, 4);

    // server 重開：原本的分頁自己接回來，不重複
    await home.restart();
    await until(async () => (await page.locator('.wb-status').innerText()) === '', '重新連上');
    await page.locator('.wb-choice').first().click();
    await item(page, 'c').waitFor();
    await page.locator('.wb-choice').first().waitFor();
    // 斷線期間寫好的，重連後補上，已經有的不重複
    const late = { ...write('d', '<p>第四塊</p>', 'board'), turn: 3, n: 0, closing: false };
    await home.restart(undefined, () => fs.appendFileSync(path.join(home.lessonDir(id), 'commands.jsonl'), `${JSON.stringify(late)}\n`));
    await item(page, 'd').waitFor();
    assert.deepEqual(await page.locator('.wb-item').evaluateAll((els) => els.map((e) => e.dataset.id)), ['a', 'b', 'c', 'd']);
  });
});

test('T10b 選完口吻立刻開課也用新的那位；上課中再換，下一回合生效', () => withHome({}, async (home) => {
  const page = await home.page();
  await page.route('**/api/preferences', async (route) => {
    if (route.request().method() === 'PUT') await new Promise((r) => setTimeout(r, 800));
    await route.continue();
  });
  await topic(page).fill('雷雨');
  await page.getByRole('button', { name: /^換老師：/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: /修理師傅/ }).click();
  await startButton(page).click();
  await page.getByText('雷雨').first().waitFor();
  const [{ id }] = await until(
    async () => { const { lessons } = (await home.api('GET', '/api/lessons')).json; return lessons.length && lessons; }, '課程建立');
  assert.equal((await home.whenStatus(id, 'ready')).tutor, 'fixer');

  const board = await home.page(`/lessons/${id}`);
  await board.getByRole('button', { name: '繼續上課' }).click();
  await board.locator('.wb-choice').first().waitFor();
  await board.getByRole('button', { name: '換老師' }).click();
  await board.locator('[data-tutor="detective"].wb-tutor-option').click();
  await until(async () => (await home.lesson(id)).tutor === 'detective', '換成偵探');
  await board.locator('.wb-choice').first().click();
  await until(() => home.teacher.of('turn').length === 2, '下一回合');
  assert.match(home.teacher.of('turn')[1].prompt, /這堂課的老師：detective（偵探/);
}));

test('T20b 備課失敗時說明原因，再試一次就接著備課', async () => {
  let broken = true;
  await withHome({ teacher: { plan(call) {
    if (broken) { call.stderr('something odd happened\n'); call.exit(3); } else call.say(VALID_BLUEPRINT);
  } } }, async (home) => {
    const page = await home.page(`/lessons/${await home.start('極光')}`);
    await page.getByRole('heading', { name: '這堂課沒準備好' }).waitFor();
    assert.match(await page.locator('main').innerText(), /something odd happened/);
    broken = false;
    await page.getByRole('button', { name: '再試一次' }).click();
    await item(page, 't1').waitFor();
  });
});

test('T21b 播放器卸下後整個拿掉：回首頁再打開，白板只有一份，首頁的鍵盤恢復正常', () => withHome({}, async (home) => {
  const id = await home.start('火山');
  await home.whenStatus(id, 'ready');
  const page = await home.page(`/lessons/${id}`);
  await page.getByRole('button', { name: '繼續上課' }).click();
  await page.locator('.wb-choice').first().waitFor();
  for (const leave of [() => page.getByRole('link', { name: '← 首頁' }).click(), () => page.goBack()]) {
    await leave();
    await page.getByRole('heading', { name: '今天想弄懂什麼？' }).waitFor();
    assert.equal(await page.locator('.wb-dock, .wb-viewport, .wb-panel, .wb-bubble').count(), 0);
    await topic(page).fill('');
    await topic(page).pressSequentially('a b');
    assert.equal(await topic(page).inputValue(), 'a b');
    const untouched = await page.evaluate(() =>
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true })));
    assert.equal(untouched, true, '白板的快速鍵不能還留在頁面上');
    await page.getByRole('link', { name: /^接著上 / }).click();
    await page.getByRole('button', { name: '繼續上課' }).click();
    await page.locator('.wb-choice').first().waitFor();
    assert.equal(await page.locator('.wb-dock').count(), 1);
    assert.equal(await item(page, 't1').count(), 1);
  }
  assert.equal(home.teacher.of('turn').length, 1, '打開課程不會叫老師');
}));
