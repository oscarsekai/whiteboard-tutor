// 老師太久沒有輸出、寫太久：先顯示還在等，到上限自動停掉。
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { choices, VALID_BLUEPRINT, write } from '../helpers.mjs';
import { closeBrowser, openUpdates, withHome } from '../home-helpers.mjs';
import { plainTurn, until } from '../fake-teacher.mjs';
import { item, saved, again } from './recover-helpers.mjs';

after(closeBrowser);
let home0; // 讓假老師看得到目前這個首頁被叫了幾次

const quietNote = (page) => page.getByText('老師好一陣子沒有動靜了，還在等它。');

test('T31 老師太久沒有輸出：顯示還在等，可以繼續等或重試；重試後舊程序已經結束', () => withHome({ times: 'stall=700,quiet=60000', teacher: { async turn(call) {
  const n = home0.teacher.of('turn').length;
  if (n === 1) call.commands([write('a', '<p>第一塊</p>', 'board', '白板')]);
  if (n < 3) return call.closed;
  call.commands([write('b', '<p>第二塊</p>', 'board'), choices()]);
} } }, async (home) => {
  home0 = home;
  const id = await home.start('沙漠');
  const page = await home.page(`/lessons/${id}`);
  await item(page, 'a').waitFor(); // 電腦慢的時候，備課中就會先出現一次
  await quietNote(page).waitFor();
  assert.equal((await home.lesson(id)).status, 'writing');
  await page.getByRole('button', { name: '繼續等' }).click();
  await quietNote(page).waitFor({ state: 'detached' });
  assert.equal(home.teacher.of('turn').length, 1, '繼續等不會重叫老師');
  await quietNote(page).waitFor();
  const old = home.teacher.running();
  assert.ok(old.length > 0);
  await again(page).click();
  await until(() => home.teacher.of('turn').length === 2, '重新叫老師');
  assert.deepEqual(home.teacher.running().filter((pid) => old.includes(pid)), [], '舊的結束之後才叫新的');
  await quietNote(page).waitFor();
  await again(page).click();
  await item(page, 'b').waitFor();
  await page.locator('.wb-choice').first().waitFor();
  assert.deepEqual(saved(home, id), ['a', 'b', ['繼續', '換個例子']]);
  assert.equal(await quietNote(page).count(), 0);
}));

test('T31b 備課時太久沒有輸出也能繼續等或重試', () => withHome({ times: 'stall=700,quiet=60000', teacher: {
  plan: (call) => (home0.teacher.of('plan').length === 1 ? call.closed : call.say(VALID_BLUEPRINT)),
} }, async (home) => {
  home0 = home;
  const page = await home.page(`/lessons/${await home.start('草原')}`);
  await quietNote(page).waitFor();
  await page.getByRole('button', { name: '繼續等' }).click();
  await quietNote(page).waitFor({ state: 'detached' });
  await quietNote(page).waitFor();
  const old = home.teacher.running();
  assert.ok(old.length > 0);
  await again(page).click();
  await until(() => home.teacher.of('plan').length === 2, '重新備課');
  assert.deepEqual(home.teacher.running().filter((pid) => old.includes(pid)), []);
  await item(page, 't1').waitFor();
}));

const QUIET = 5000;
/** 只是避免卡住時永遠等下去，電腦慢時不算失敗；通過時不會多花時間。 */
const PATIENT = 90_000;

test('T32 一直沒有輸出就自動停掉：一般回合是中斷，排隊中的課開始寫；按過繼續等就重新算', () => withHome({ times: `stall=500,quiet=${QUIET}`, teacher: {
  async turn(call) {
    if (call.prompt.includes('第三堂')) return call.commands(plainTurn(3));
    call.commands([write('a', '<p>第一塊</p>', 'board', '白板')]);
    await call.closed;
  },
} }, async (home) => {
  // 三堂課都排好、頁面也開好之前一直按繼續等：老師啟動得多慢都不會先被停掉
  const waiting = [];
  let preparing = true;
  const keep = (async () => {
    while (preparing) {
      for (const id of waiting) await home.api('POST', `/api/lessons/${id}/events`, { kind: 'wait' });
      await new Promise((r) => setTimeout(r, 200));
    }
  })();
  let first, second, third, page;
  try {
    waiting.push(first = await home.start('第一堂'));
    page = await home.page(`/lessons/${first}`);
    page.setDefaultTimeout(PATIENT);
    await item(page, 'a').waitFor();
    waiting.push(second = await home.start('第二堂'));
    await home.whenStatus(second, 'writing', PATIENT);
    third = await home.start('第三堂');
    assert.equal((await home.lesson(third)).queued, true);
  } finally {
    preparing = false;
    await keep;
  }
  const wait = page.getByRole('button', { name: '繼續等' });
  await wait.waitFor();
  const pressed = Date.now();
  await wait.click();
  await home.whenStatus(first, 'interrupted', PATIENT);
  // 只看至少等了多久：電腦慢只會更久；沒有重新算的話，按之前安靜的時間也算進去，會不到
  assert.ok(Date.now() - pressed >= QUIET, `按了繼續等之後 ${Date.now() - pressed} 毫秒就停掉`);
  await home.whenStatus(second, 'interrupted', PATIENT);
  for (const id of [first, second]) assert.equal((await home.lesson(id)).error.code, 'quiet');
  await until(() => home.teacher.of('plan').some((c) => c.prompt.includes('第三堂')), '排隊中的課開始寫', PATIENT);
  await page.getByText('老師太久沒有回應，已經停掉。').waitFor();
  assert.equal(await item(page, 'a').count(), 1);
  await until(() => home.teacher.running().length === 0, '停掉的老師程序都結束', PATIENT);
}));

/** 一直有動靜，直到程序被停掉。 */
const chatter = async (call) => {
  let open = true;
  void call.closed.then(() => (open = false));
  while (open) {
    call.event({ type: 'stream_event', event: { type: 'content_block_start', content_block: { type: 'thinking' } } });
    await new Promise((r) => setTimeout(r, 100));
  }
};

test('T32b 一直有輸出但寫太久也會停掉：回合是中斷，備課是沒準備好；備課的時間算到第一條出現為止', () => withHome({ times: 'turn=1500,prepare=3000', teacher: {
  async plan(call) {
    if (call.prompt.includes('只會想')) return chatter(call);
    if (call.prompt.includes('教案很慢')) await new Promise((r) => setTimeout(r, 1800));
    call.say(VALID_BLUEPRINT);
  },
  async turn(call) {
    if (!call.prompt.includes('教案很慢')) call.commands([write('a', '<p>第一塊</p>', 'board', '白板')]);
    await chatter(call);
  },
} }, async (home) => {
  const turn = await home.start('寫不完');
  const l = await home.whenStatus(turn, 'interrupted');
  assert.deepEqual([l.error.code, l.total], ['slow', 1]);
  const plan = await home.start('只會想');
  const started = Date.now();
  const slow = await home.start('教案很慢');
  assert.equal((await home.whenStatus(plan, 'not_ready')).error.code, 'slow');
  assert.equal((await home.whenStatus(slow, 'not_ready')).error.code, 'slow');
  assert.ok(Date.now() - started < 4500, '寫好教案不會重新起算');
  const page = await home.page(`/lessons/${plan}`);
  await page.getByText('老師寫太久了，已經停掉。').waitFor();
}));

test('T31c 兩個分頁同時按重試：只重新叫一次老師，狀態不會停在中斷或排隊中', () => withHome({ times: 'stall=700,quiet=60000', teacher: { async turn(call) {
  if (home0.teacher.of('turn').length > 1) return call.commands([write('b', '<p>第二塊</p>', 'board'), choices()]);
  call.commands([write('a', '<p>第一塊</p>', 'board', '白板')]);
  await call.closed;
} } }, async (home) => {
  home0 = home;
  const id = await home.start('濕地');
  await until(async () => {
    const l = await home.lesson(id);
    return l.status === 'writing' && l.progress?.stalled; // 電腦慢的時候，備課中就會先太久沒動靜
  }, '太久沒動靜');
  const stream = openUpdates(home, id);
  await until(() => stream.updates.some((u) => u.type === 'state'), '接上推送');
  const retry = () => home.api('POST', `/api/lessons/${id}/events`, { kind: 'retry' });
  assert.deepEqual((await Promise.all([retry(), retry()])).map((r) => r.status), [200, 200]);
  const l = await home.whenStatus(id, 'ready');
  assert.deepEqual([l.queued, l.error], [false, null]);
  assert.equal(home.teacher.of('turn').length, 2);
  await until(() => stream.updates.some((u) => u.lesson?.status === 'ready'), '推送寫好了');
  assert.equal(stream.updates.some((u) => u.lesson?.status === 'interrupted'), false, '重試途中不會閃過中斷');
  stream.close();
}));
