// 同時最多兩堂在寫；同一堂課同一時間只有一次在叫 AI。從首頁外面測。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { choices, write } from '../helpers.mjs';
import { asked, gate, plainTurn, until } from '../fake-teacher.mjs';
import { withHome } from '../home-helpers.mjs';

const post = (home, id, event) => home.api('POST', `/api/lessons/${id}/events`, event);

test('T31 三堂課同時開始：兩堂在寫，第三堂排隊並說在等哪兩堂；前面寫完就輪到它', async () => {
  const holds = { 甲課: gate(), 乙課: gate(), 丙課: gate() };
  const turn = async (call) => {
    await Object.entries(holds).find(([title]) => call.prompt.includes(`課名：${title}`))[1].wait();
    call.commands(plainTurn(1));
  };
  await withHome({ teacher: { turn } }, async (home) => {
    const ids = await Promise.all(Object.keys(holds).map((title) => home.start(title)));
    await until(() => home.teacher.of('turn').length === 2, '兩堂都在寫');
    const lessons = await Promise.all(ids.map((id) => home.lesson(id)));
    const waiting = lessons.filter((l) => l.queued);
    const writing = lessons.filter((l) => !l.queued);
    assert.equal(waiting.length, 1);
    assert.deepEqual(waiting[0].waitingFor.map((l) => l.id).sort(), writing.map((l) => l.id).sort());
    assert.equal(home.teacher.of('plan').length, 2, '排隊的還沒開始備課');
    holds[writing[0].title].open();
    await home.whenStatus(writing[0].id, 'ready');
    await until(() => home.teacher.of('turn').length === 3, '輪到排隊的那一堂');
    assert.equal((await home.lesson(writing[1].id)).status, 'preparing');
    for (const hold of Object.values(holds)) hold.open();
    for (const id of ids) await home.whenStatus(id, 'ready');
  });
});

test('T47 老師正在寫時發問：寫完才接著回應；按重試：停掉正在寫的重寫這一回合。同一時間都只有一次在叫 AI', async () => {
  const hold = gate();
  let now = 0;
  let most = 0;
  let turns = 0;
  const turn = async (call) => {
    most = Math.max(most, ++now);
    void call.closed.then(() => (now -= 1));
    turns += 1;
    if (turns === 1) {
      call.commands(plainTurn(1).slice(0, 2));
      await hold.wait();
      return call.commands([choices()]);
    }
    if (turns === 2) {
      call.commands([write('half', '<p>寫到一半</p>', 'board')]);
      return call.closed;
    }
    call.commands([write('again', '<p>重寫的</p>', 'board'), choices()]);
  };
  await withHome({ teacher: { turn } }, async (home) => {
    const id = await home.start('季風');
    await home.whenStatus(id, 'writing');
    assert.equal((await post(home, id, { kind: 'ask', type: 'chat', text: '為什麼夏天吹南風' })).status, 200);
    assert.equal(turns, 1, '不打斷正在寫的');
    hold.open();
    await until(() => turns === 2, '寫完接著回應');
    assert.match(asked(home.teacher.of('turn')[1]), /為什麼夏天吹南風/);
    await until(async () => (await home.lesson(id)).total === 4, '寫到一半');
    assert.equal((await post(home, id, { kind: 'retry' })).status, 200);
    await until(() => turns === 3, '重新寫');
    assert.equal((await home.whenStatus(id, 'ready')).turns, 2, '還是同一回合');
    assert.match(asked(home.teacher.of('turn')[2]), /為什麼夏天吹南風/);
    assert.equal(most, 1);
  });
});
