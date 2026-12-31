// 教案不合格、老師當掉、只回說明文字：停下來說明原因，重試接著寫。
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { choices, commands, PLAN_PARTS, say, VALID_BLUEPRINT, write } from '../helpers.mjs';
import { asked, plainTurn, until } from '../fake-teacher.mjs';
import { closeBrowser, withHome } from '../home-helpers.mjs';
import { item, saved, bad, again } from './recover-helpers.mjs';

after(closeBrowser);
let home0; // 讓假老師看得到目前這個首頁被叫了幾次
const BROKEN_PLAN = VALID_BLUEPRINT.replace(/## (從哪個問題開始|換個情境考你)\n.*\n\n/g, '');

test('T28 教案不合格：老師收到缺哪些段落並重寫；重寫 2 次仍不合格就是沒準備好，可以重試', async () => {
  let good = 2; // 第幾次開始寫對
  await withHome({ teacher: { plan: (call) => call.say(home0.teacher.of('plan').length >= good ? VALID_BLUEPRINT : BROKEN_PLAN) } },
    async (home) => {
    home0 = home;
    await home.whenStatus(await home.start('彗星'), 'ready');
    const second = asked(home.teacher.of('plan')[1]);
    assert.match(second, /缺少段落「## 從哪個問題開始」/);
    assert.match(second, /缺少段落「## 換個情境考你」/);
    assert.ok(second.includes(`## 學完能做到什麼\n${PLAN_PARTS.學完能做到什麼}`), '附上一次寫的教案');
    assert.equal(home.teacher.of('plan').length, 2);

    good = Infinity;
    const id = await home.start('隕石');
    const page = await home.page(`/lessons/${id}`);
    await page.getByRole('heading', { name: '這堂課沒準備好' }).waitFor();
    assert.equal(home.teacher.of('plan').length, 5, '寫 1 次、重寫 2 次');
    assert.match(await page.locator('main').innerText(), /老師寫的教案不完整[\s\S]*從哪個問題開始/);
    assert.equal(home.teacher.of('turn').length, 1, '教案不合格不會開始寫回合');
    good = 0;
    await again(page).click();
    await item(page, 't2').waitFor();
    assert.equal((await home.lesson(id)).error, null);
  });
});

test('T101 老師只回一段說明文字：顯示那段文字與重試，沒有出現空白板加「繼續」', async () => {
  let talk = true;
  await withHome(
    { teacher: { turn: (call) => (talk ? call.say('抱歉，這個主題我需要更多資訊。\n') : call.commands(plainTurn(home0.teacher.of('turn').length))) } },
      async (home) => {
    home0 = home;
    const id = await home.start('颱風');
    const page = await home.page(`/lessons/${id}`);
    await page.getByRole('heading', { name: '這堂課沒準備好' }).waitFor();
    assert.match(await page.locator('main').innerText(), /抱歉，這個主題我需要更多資訊。/);
    assert.deepEqual(commands(home.lessonDir(id)), []);
    talk = false;
    await again(page).click();
    await item(page, 't2').waitFor();
    assert.equal(home.teacher.of('plan').length, 1, '教案已經有了，不重寫');

    // 上到一半的回合也一樣
    talk = true;
    await page.locator('.wb-choice').first().click();
    await page.getByText('抱歉，這個主題我需要更多資訊。').waitFor();
    assert.equal((await home.lesson(id)).status, 'interrupted');
    assert.equal(await page.locator('.wb-choice').count(), 0);
    talk = false;
    await again(page).click();
    await item(page, 't4').waitFor();
    assert.equal(await page.getByText('抱歉，這個主題我需要更多資訊。').count(), 0);
  });
});

test('T29 老師寫到一半當掉：已播的留著，狀態是中斷並顯示原因；重試後從後面接著寫，沒有重複', async () => {
  let broken = true;
  await withHome({ teacher: { async turn(call) {
    if (!broken) return call.commands([write('b', '<p>第二塊</p>', 'board'), choices()]);
    call.commands([write('a', '<p>第一塊</p>', 'board', '白板'), say('講到這裡'), bad('held')]);
    call.stderr('segmentation fault in agent\n');
    call.exit(3);
  } } }, async (home) => {
    const id = await home.start('珊瑚');
    const page = await home.page(`/lessons/${id}`);
    await page.getByText(/segmentation fault in agent/).waitFor();
    assert.equal((await home.lesson(id)).status, 'interrupted');
    await until(async () => await item(page, 'a').innerText() === '第一塊', '已播的留著');
    assert.equal(home.teacher.of('fix').length, 0, '當掉之前擱著的不重寫');
    // 重新整理也直接看得到原因與重試
    await page.reload();
    await page.getByText(/segmentation fault in agent/).waitFor();
    broken = false;
    await again(page).click();
    await item(page, 'b').waitFor();
    await page.locator('.wb-choice').first().waitFor();
    const second = asked(home.teacher.of('turn')[1]);
    assert.match(second, /從後面接著寫/);
    assert.ok(second.includes('第一塊') && second.includes('講到這裡') && !second.includes('放錯欄'));
    assert.deepEqual(saved(home, id), ['a', '講到這裡', 'b', ['繼續', '換個例子']]);
    assert.deepEqual(commands(home.lessonDir(id)).map((c) => [c.turn, c.n]), [[1, 0], [1, 1], [1, 2], [1, 3]]);
    assert.deepEqual(await page.locator('.wb-item').evaluateAll((els) => els.map((e) => e.dataset.id)), ['a', 'b']);
  });
});

test('T29b 選項都寫好了才當掉：重試直接開放選項，不會多寫一次', () => withHome({ teacher: { turn(call) {
  call.commands(plainTurn(1));
  call.exit(3);
} } }, async (home) => {
  const id = await home.start('珊瑚');
  const page = await home.page(`/lessons/${id}`);
  await again(page).click();
  await page.locator('.wb-choice').first().waitFor();
  assert.equal(commands(home.lessonDir(id)).length, 3);
  assert.equal(home.teacher.of('turn').length, 1);
}));

test('T101d 寫到一半當掉，重試時老師只回說明文字：還是中斷並顯示那段文字，不補「繼續」', () => withHome({ teacher: { turn(call) {
  if (home0.teacher.of('turn').length > 1) return call.say('抱歉，我寫不下去了。\n');
  call.commands([write('a', '<p>第一塊</p>', 'board', '白板')]);
  call.exit(3);
} } }, async (home) => {
  home0 = home;
  const id = await home.start('露水');
  const page = await home.page(`/lessons/${id}`);
  await again(page).click();
  await page.getByText('抱歉，我寫不下去了。').waitFor();
  assert.equal((await home.lesson(id)).status, 'interrupted');
  assert.deepEqual(saved(home, id), ['a']);
}));
