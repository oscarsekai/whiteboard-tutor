// 排隊與等著回答：取消備課、寫的時候又發問、兩堂在寫時排隊。
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { choices, commands, write } from '../helpers.mjs';
import { asked, gate, plainTurn, until } from '../fake-teacher.mjs';
import { closeBrowser, freePort, withHome } from '../home-helpers.mjs';
import { item, post, resume, say, end } from './lesson-page-helpers.mjs';

after(closeBrowser);
const cancel = (page) => page.getByRole('button', { name: '取消這堂課' });

test('T22 備課中按「取消這堂課」：老師程序結束，課程移到最近刪除，回到首頁', () => withHome({ teacher: { plan: (call) => call.closed } }, async (home) => {
  const id = await home.start('極地');
  await until(() => home.teacher.of('plan').length === 1, '老師開始備課');
  const planning = home.teacher.running(); // 打開頁面還會另外問模型清單，不算
  assert.equal(home.teacher.runningTeachers(), 1);
  const page = await home.page(`/lessons/${id}`);
  const other = await home.page(`/lessons/${id}`);
  await cancel(other).waitFor();
  await page.route(`**/api/lessons/*`, (route) => (route.request().method() === 'DELETE' ? route.abort() : route.continue()));
  await cancel(page).click();
  await page.getByText('沒有取消成，請再按一次。').waitFor();
  assert.equal((await home.lesson(id)).status, 'preparing', '沒取消成就照常備課');
  await page.unroute(`**/api/lessons/*`);
  await cancel(page).click();
  await page.getByRole('heading', { name: '今天想弄懂什麼？' }).waitFor();
  assert.equal(new URL(page.url()).pathname, '/');
  assert.deepEqual(home.teacher.running().filter((pid) => planning.includes(pid)), []);
  assert.deepEqual((await home.api('GET', '/api/lessons')).json.lessons, []);
  assert.deepEqual((await home.api('GET', '/api/lessons?trash=1')).json.lessons.map((l) => l.id), [id]);
  await other.getByText('找不到這堂課，可能已經刪除了。').waitFor();
  assert.equal((await home.api('DELETE', `/api/lessons/${id}`)).json.error.code, 'not_found');
}));

test('T33 老師寫到一半連問兩題後關掉頁面：這一回合照常寫完，接著自動開始一回合，兩題一起回答', async () => {
  const hold = gate();
  await withHome({ teacher: { async turn(call) {
    const n = home0.teacher.of('turn').length;
    if (n !== 2) return call.commands(plainTurn(n));
    call.commands([write('half', '<p>寫到一半</p>', 'board')]);
    await hold.wait();
    call.commands([write('rest', '<p>寫完了</p>', 'board'), choices()]);
  } } }, async (home) => {
    home0 = home;
    const id = await home.start('季風');
    await home.whenStatus(id, 'ready');
    const page = await resume(home, id);
    await page.locator('.wb-choice').first().click();
    await item(page, 'half').waitFor();
    await say(page, '為什麼夏天吹南風？');
    await until(async () => (await home.lesson(id)).pendingQuestions === 1, '第一題收到');
    await say(page, '那冬天呢？');
    await until(async () => (await home.lesson(id)).pendingQuestions === 2, '第二題收到');
    await page.close();
    assert.equal(home.teacher.of('turn').length, 2, '不打斷正在寫的');
    hold.open();
    await until(() => home.teacher.of('turn').length === 3, '自動開始下一回合');
    const last = await home.whenStatus(id, 'ready');
    assert.deepEqual([last.turns, last.pendingQuestions, last.answered], [3, 0, false]);
    const third = asked(home.teacher.of('turn')[2]);
    assert.ok(third.includes('為什麼夏天吹南風？') && third.includes('那冬天呢？'));
    assert.deepEqual(commands(home.lessonDir(id)).filter((c) => c.turn === 2).map((c) => c.id ?? c.options),
      ['half', 'rest', ['繼續', '換個例子']]);
    assert.equal((await post(home, id, { kind: 'answer', turn: 2, optionIndex: 0 })).json.error.code, 'answered', '那一回合原本的選項不再收');
    assert.equal(home.teacher.of('turn').length, 3);
  });
});

let home0; // 讓假老師看得到目前這個首頁被叫了幾次

test('T33b 寫完了、排隊等著回答時 server 被關掉：重新啟動後自動回答', async () => {
  const hold = gate();
  let stuck = true;
  await withHome({ teacher: { async turn(call) {
    const n = home0.teacher.of('turn').length;
    if (stuck && /課名：[乙丙]課/.test(call.prompt)) return call.closed;
    if (n === 1) { call.commands([write('first', '<p>先寫這塊</p>', 'board', '白板')]); await hold.wait(); return call.commands([choices()]); }
    call.commands(plainTurn(n));
  } } }, async (home) => {
    home0 = home;
    const id = await home.start('甲課');
    await home.whenStatus(id, 'writing');
    await home.start('乙課');
    await home.start('丙課');
    await until(() => home.teacher.of('turn').length === 2, '乙課也在寫');
    assert.equal((await post(home, id, { kind: 'ask', type: 'chat', text: '還沒回答的問題' })).status, 200);
    hold.open();
    await until(() => home.teacher.of('turn').length === 3, '丙課先寫');
    const l = await home.lesson(id);
    assert.deepEqual([l.status, l.queued, l.turns, l.pendingQuestions], ['writing', true, 1, 1]);
    stuck = false;
    await home.restart('SIGKILL');
    assert.equal((await home.whenStatus(id, 'ready')).turns, 2);
    assert.ok(home.teacher.of('turn').some((c) => asked(c).includes('還沒回答的問題')));
  });
});

test('T33c 重新啟動首頁不會替正在終端機上課的課回答', () => withHome({}, async (home) => {
  const id = await home.start('甲課');
  await home.whenStatus(id, 'ready');
  const dir = home.lessonDir(id);
  const terminal = home.h.start(['serve', dir, '--port', String(await freePort())]);
  try {
    await home.whenStatus(id, 'terminal');
    assert.equal(home.h.run(['say', dir, '在終端機問的']).status, 0);
    await home.restart();
    const other = await home.start('乙課');
    await home.whenStatus(other, 'ready');
    assert.equal((await home.lesson(id)).status, 'terminal');
    assert.equal(home.teacher.of('turn').length, 2, '只有甲課與乙課的第一回合');
  } finally {
    terminal.kill();
    await new Promise((r) => (terminal.exitCode === null && terminal.signalCode === null ? terminal.on('close', r) : r()));
  }
}));

test('T35 已有兩堂在寫：新開的與送出回答的都顯示排隊中和正在寫的是哪兩堂，前面寫完自動開始', async () => {
  const [first, second] = [gate(), gate()];
  await withHome({ teacher: { async turn(call) {
    if (call.prompt.includes('課名：甲課')) await first.wait();
    if (call.prompt.includes('課名：乙課')) await second.wait();
    call.commands(plainTurn(home0.teacher.of('turn').length));
  } } }, async (home) => {
    home0 = home;
    const half = await home.start('上到一半的課');
    await home.whenStatus(half, 'ready');
    const [a, b] = [await home.start('甲課'), await home.start('乙課')];
    await until(() => home.teacher.of('turn').length === 3, '兩堂都在寫');
    const page = await resume(home, half);
    await page.locator('.wb-choice').first().click();
    const waiting = page.getByText('排隊中，老師正在寫：甲課、乙課');
    await waiting.waitFor();
    const fresh = await home.start('新的課');
    const board = await home.page(`/lessons/${fresh}`);
    await board.getByText('排隊中，老師正在寫：甲課、乙課').waitFor();
    assert.equal(await cancel(board).count(), 1);
    assert.equal(await cancel(page).count(), 0, '上到一半的課沒有「取消這堂課」');
    await page.reload();
    await waiting.waitFor();
    assert.equal(await cancel(page).count(), 0);
    assert.equal(home.teacher.of('turn').length, 3, '還沒輪到');

    first.open();
    await home.whenStatus(a, 'ready');
    await home.whenStatus(half, 'ready');
    assert.equal(asked(home.teacher.of('turn')[3]).includes('"text":"繼續"'), true, '先排的先寫');
    await home.whenStatus(fresh, 'ready');
    await item(page, 't4').waitFor();
    assert.equal((await home.lesson(b)).status, 'preparing');
    second.open();
    await home.whenStatus(b, 'ready');
  });
});

test('T35b 中斷的課重試也要排隊；排隊中按結束就排收尾，排隊中取消就不會開始', async () => {
  const hold = gate();
  let broken = true;
  await withHome({ teacher: { async turn(call) {
    if (/課名：[甲乙]課/.test(call.prompt)) await hold.wait();
    else if (broken) { call.commands([write('a', '<p>第一塊</p>', 'board', '白板')]); return call.exit(3); }
    call.commands(plainTurn(home0.teacher.of('turn').length));
  } } }, async (home) => {
    home0 = home;
    const half = await home.start('中斷的課');
    await home.whenStatus(half, 'interrupted');
    broken = false;
    await home.start('甲課');
    await home.start('乙課');
    await until(() => home.teacher.of('turn').length === 3, '兩堂都在寫');
    const page = await home.page(`/lessons/${half}`);
    await page.getByRole('button', { name: '再試一次' }).click();
    const waiting = page.getByText('排隊中，老師正在寫：甲課、乙課');
    await waiting.waitFor();
    await end(page).click();
    await home.whenStatus(half, 'closing');
    await waiting.waitFor();
    const gone = await home.start('不上了');
    const board = await home.page(`/lessons/${gone}`);
    await cancel(board).click();
    await board.getByRole('heading', { name: '今天想弄懂什麼？' }).waitFor();
    hold.open();
    await home.whenStatus(half, 'done');
    await item(page, 'summary').waitFor();
    assert.equal(home.teacher.of('turn').length, 3);
    assert.equal(home.teacher.of('plan').length, 3, '取消的那堂沒有開始備課');
  });
});
