// 寫到一半 server 被強制關掉，再啟動接得回來。
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { choices, commands, write } from '../helpers.mjs';
import { asked, plainTurn, until } from '../fake-teacher.mjs';
import { closeBrowser, withHome } from '../home-helpers.mjs';
import { item, post, say, end, download, again } from './lesson-page-helpers.mjs';

after(closeBrowser);
let home0; // 讓假老師看得到目前這個首頁被叫了幾次

test('T36 備課、寫回合、收尾途中強制關掉 server 再啟動：已寫的還在，狀態是沒準備好、中斷、上完了，都能重試，舊的老師程序沒有留著', async () => {
  let stuck = true;
  const stop = async (call, commandsSoFar, rest) => {
    if (!stuck) return rest(call);
    call.linger();
    call.commands(commandsSoFar);
    await call.closed;
  };
  await withHome({ teacher: {
    plan: (call) => (call.prompt.includes('課名：備課的') ? stop(call, [], home0.teacher.defaults.plan) : home0.teacher.defaults.plan(call)),
    turn: (call) =>
      stop(call, [write('half', '<p>寫到一半</p>', 'board', '白板')], () =>
        call.commands([write('rest', '<p>接著寫</p>', 'board', '白板'), choices()])),
    final: (call) => stop(call, [write('sum1', '<p>整理到一半</p>', 'board')], () => call.commands([write('sum2', '<p>整理完了</p>', 'board')])),
  } }, async (home) => {
    home0 = home;
    const [planning, writing] = [await home.start('備課的'), await home.start('寫回合的')];
    const [p1, p2] = [await home.page(`/lessons/${planning}`), await home.page(`/lessons/${writing}`)];
    await item(p2, 'half').waitFor();
    await say(p2, '關掉前問的');
    await until(() => home.teacher.of('plan').length === 2, '備課中');
    const kill = async () => {
      const old = home.teacher.running();
      assert.ok(old.length > 0);
      await home.restart('SIGKILL', () => {
        // Linux 的檔案鎖會跟著 server 一起停；macOS 的不會，要靠下次啟動清掉
        if (process.platform === 'darwin') assert.ok(home.teacher.running().some((pid) => old.includes(pid)), 'server 不在了，老師還活著');
      });
      assert.deepEqual(home.teacher.running(), []);
    };
    await kill();
    await Promise.all([p1.reload(), p2.reload()]);
    await p1.getByRole('heading', { name: '這堂課沒準備好' }).waitFor();
    await p2.getByText('白板家教重新啟動過').waitFor();
    await item(p2, 'half').waitFor();
    assert.deepEqual([(await home.lesson(planning)).status, (await home.lesson(writing)).status], ['not_ready', 'interrupted']);

    // 中斷的課按結束，收尾到一半再關一次
    await end(p2).click();
    await item(p2, 'sum1').waitFor();
    await kill();
    await p2.reload();
    await p2.getByText(/重點整理沒有寫成.*白板家教重新啟動過/).waitFor();
    await download(p2).waitFor();
    await item(p2, 'sum1').waitFor();
    assert.equal((await home.lesson(writing)).status, 'done');
    assert.ok(asked(home.teacher.of('final')[0]).includes('關掉前問的'), '關掉前問的問題還在');

    stuck = false;
    await again(p2).click();
    await item(p2, 'sum2').waitFor();
    assert.equal((await home.whenStatus(writing, 'done')).closeFailed, false);
    assert.deepEqual(commands(home.lessonDir(writing)).map((c) => c.id), ['half', 'sum1', 'sum2']);
    await again(p1).click();
    await item(p1, 'rest').waitFor();
    await home.whenStatus(planning, 'ready');
  });
});

test('T36b 寫到一半時問了問題又被強制關掉：重試寫完後，自動接著回答；排隊中的重開後繼續排', async () => {
  let stuck = true;
  await withHome({ teacher: { async turn(call) {
    const n = home0.teacher.of('turn').length;
    if (!stuck) return call.commands(plainTurn(n));
    call.commands([write(`half${n}`, '<p>寫到一半</p>', 'board', '白板')]);
    await call.closed;
  } } }, async (home) => {
    home0 = home;
    const [a, b] = [await home.start('甲課'), await home.start('乙課')];
    await Promise.all([a, b].map((id) => home.whenStatus(id, 'writing')));
    const c = await home.start('丙課');
    assert.equal((await post(home, a, { kind: 'ask', type: 'chat', text: '關掉前問的' })).status, 200);
    stuck = false;
    await home.restart('SIGKILL');
    await home.whenStatus(c, 'ready');
    assert.equal((await home.lesson(a)).status, 'interrupted');
    assert.equal((await post(home, a, { kind: 'retry' })).status, 200);
    const l = await until(async () => { const x = await home.lesson(a); return x.turns === 2 && x.status === 'ready' && x; }, '接著回答');
    assert.equal(l.pendingQuestions, 0);
    assert.ok(asked(home.teacher.of('turn').at(-1)).includes('關掉前問的'));
  });
});
