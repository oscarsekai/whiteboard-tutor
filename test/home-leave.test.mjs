// 取消、排隊、離開、重開 server、下課都接得回來：T22、T33–T36、T38、T39、T65、T66、T74。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import { choices, commands, events, write } from './helpers.mjs';
import { chromium } from 'playwright';
import { asked, closeBrowser, freePort, gate, openUpdates, plainTurn, until, withHome } from './home-helpers.mjs';

after(closeBrowser);

const item = (page, id) => page.locator(`[data-id="${id}"]`);
const post = (home, id, event) => home.api('POST', `/api/lessons/${id}/events`, event);
/** 打開一堂已經寫好的課，播到可以作答。 */
const resume = async (home, id) => {
  const page = await home.page(`/lessons/${id}`);
  await page.getByRole('button', { name: '繼續上課' }).click();
  await page.locator('.wb-choice').first().waitFor();
  return page;
};
/** 在輸入框發問，等 server 回應了才返回。 */
const say = async (page, text) => {
  await page.locator('.wb-input input').fill(text);
  const answered = page.waitForResponse((r) => r.url().endsWith('/events'));
  await page.locator('.wb-input input').press('Enter');
  await answered;
};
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
    assert.deepEqual(commands(home.lessonDir(id)).filter((c) => c.turn === 2).map((c) => c.id ?? c.options), ['half', 'rest', ['繼續', '換個例子']]);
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

const end = (page) => page.getByRole('button', { name: '結束課程' });

test('T34 老師寫到一半時按結束：這一回合停掉，出現重點整理；兩個分頁都按也只收尾一次', async () => {
  const hold = gate();
  await withHome({ teacher: {
    async turn(call) { call.commands([write('half', '<p>寫到一半</p>', 'board', '白板')]); await call.closed; },
    async final(call) { await hold.wait(); await home0.teacher.defaults.final(call); },
  } }, async (home) => {
    home0 = home;
    const id = await home.start('季風');
    const page = await home.page(`/lessons/${id}`);
    await item(page, 'half').waitFor();
    const old = home.teacher.running();
    assert.ok(old.length > 0);
    const stream = openUpdates(home, id);
    await until(() => stream.updates.some((u) => u.type === 'state'), '接上推送');
    await page.route('**/events', async (route) => { // 等另一個分頁也要送時一起送
      await Promise.all([route.continue(), post(home, id, { kind: 'end' }), post(home, id, { kind: 'end' })]);
    });
    await end(page).click();
    await until(() => home.teacher.of('final').length === 1, '開始收尾');
    const closing = await home.lesson(id);
    assert.deepEqual([closing.status, closing.queued], ['closing', false]);
    assert.deepEqual(home.teacher.running().filter((pid) => old.includes(pid)), [], '寫到一半的停掉了');
    await page.getByText('老師正在收尾…').waitFor();
    hold.open();
    await item(page, 'summary').waitFor();
    await home.whenStatus(id, 'done');
    assert.equal(home.teacher.of('final').length, 1);
    assert.equal(events(home.lessonDir(id)).filter((e) => e.name === 'lesson_ended').length, 1);
    assert.equal(await page.locator('.wb-choice').count(), 0);
    assert.equal(stream.updates.some((u) => u.lesson?.status === 'interrupted'), false, '途中不會閃過中斷');
    stream.close();
  });
});

for (const kinds of [['retry', 'end'], ['end', 'retry']]) {
  test(`T34b 兩個分頁同時按重試與結束（先到的是 ${kinds[0]}）：一樣停掉這一回合並收尾`, () => withHome({ teacher: {
    async turn(call) { call.commands([write('half', '<p>寫到一半</p>', 'board', '白板')]); await call.closed; },
  } }, async (home) => {
    const id = await home.start('季風');
    await home.whenStatus(id, 'writing');
    const res = await Promise.all(kinds.map((kind) => post(home, id, { kind })));
    assert.deepEqual(res.map((r) => r.status), [200, 200]);
    const l = await home.whenStatus(id, 'done');
    assert.deepEqual([l.closeFailed, l.hasReview, home.teacher.of('final').length], [false, true, 1]);
    assert.deepEqual(home.teacher.running(), []);
  }));
}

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

const download = (page) => page.getByRole('link', { name: '下載複習包' });
/** 按下載，存成檔案；回傳檔名與路徑。 */
const saveReview = async (home, page) => {
  const [got] = await Promise.all([page.waitForEvent('download'), download(page).click()]);
  const file = path.join(home.h.home, 'saved-review.html');
  await got.saveAs(file);
  return { name: got.suggestedFilename(), file };
};

test('T65、T74 按結束課程：出現重點整理、狀態是上完了；下載的複習包是單一檔案，關掉 server 也能打開', async () => {
  let saved;
  await withHome({}, async (home) => {
    const id = await home.start('季風／洋流 (1)');
    await home.whenStatus(id, 'ready');
    const page = await resume(home, id);
    assert.equal(await download(page).count(), 0, '還沒上完沒有複習包');
    assert.deepEqual([(await home.api('GET', `/api/lessons/${id}/review`)).status, (await home.api('GET', `/api/lessons/${id}/review`)).json.error.code], [409, 'no_review']);
    await end(page).click();
    await item(page, 'summary').waitFor();
    assert.equal((await home.whenStatus(id, 'done')).closeFailed, false);
    await page.getByText('這堂課上完了').waitFor();
    saved = await saveReview(home, page);
    assert.match(saved.name, /季風.*洋流 \(1\).*\.html$/);
    await page.reload();
    await download(page).waitFor();
    assert.equal(await page.getByRole('button', { name: '再試一次' }).count(), 0);
  });
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ offline: true });
    const page = await context.newPage();
    const asks = [];
    page.on('request', (r) => { if (!/^(file|data|blob):/.test(r.url())) asks.push(r.url()); });
    await page.goto(`file://${saved.file}?cps=1000&wcps=1000`);
    await page.getByRole('button', { name: '全部顯示' }).click();
    await item(page, 'summary').waitFor();
    assert.equal(await item(page, 't1').innerText(), '第 1 塊板書');
    assert.deepEqual(asks.filter((u) => u.startsWith('http://127.0.0.1')), []);
  } finally {
    await browser.close();
  }
});

test('T66 老師不能用時按結束：仍算上完、複習包可以下載；老師能用之後可以重試收尾', () => withHome({}, async (home) => {
  const id = await home.start('季風');
  await home.whenStatus(id, 'ready');
  const page = await resume(home, id);
  const program = path.join(home.teacher.dir, 'claude');
  fs.renameSync(program, `${program}.off`);
  await end(page).click();
  const l = await home.whenStatus(id, 'done');
  assert.deepEqual([l.closeFailed, l.hasReview, l.queued, l.error.code], [true, true, false, 'teacher_unavailable']);
  await page.getByText(/重點整理沒有寫成/).waitFor();
  assert.ok(fs.readFileSync((await saveReview(home, page)).file, 'utf8').includes('第 1 塊板書'));
  await page.reload();
  await page.getByText(/重點整理沒有寫成/).waitFor();
  fs.renameSync(`${program}.off`, program);
  await page.getByRole('button', { name: '再試一次' }).click();
  await item(page, 'summary').waitFor();
  assert.equal((await home.whenStatus(id, 'done')).closeFailed, false);
  await page.getByText('這堂課上完了').waitFor();
  assert.ok(fs.readFileSync((await saveReview(home, page)).file, 'utf8').includes('重點整理'));
  assert.equal(events(home.lessonDir(id)).filter((e) => e.name === 'lesson_ended').length, 1);
}));

test('收尾時重點整理被退掉、只留下講解：說明沒有寫成，再試一次就補上，講過的不重複', () => withHome({ teacher: {
  final: (call) => call.commands(call.prompt.includes('這回合已經寫了下面這些')
    ? [write('summary', '<p>重點整理</p>', 'board')]
    : [{ do: 'say', words: '今天學到這些' }, { ...write('path', '<p>打勾</p>', 'board'), place: 'recap' }, write('summary', '<p>重點整理</p>', 'no_such_board')]),
  fix: (call) => call.say('{}'),
} }, async (home) => {
  const id = await home.start('季風');
  await home.whenStatus(id, 'ready');
  const page = await resume(home, id);
  await end(page).click();
  const l = await home.whenStatus(id, 'done');
  assert.deepEqual([l.closeFailed, l.hasReview, l.error?.code], [true, true, 'no_summary']);
  await page.getByText(/重點整理沒有寫成/).waitFor();
  await page.getByRole('button', { name: '再試一次' }).click();
  await item(page, 'summary').waitFor();
  assert.equal((await home.whenStatus(id, 'done')).closeFailed, false);
  await page.getByText('這堂課上完了').waitFor();
  assert.equal(commands(home.lessonDir(id)).filter((c) => c.closing && c.do === 'say').length, 1);
}));

test('T65b 重點整理寫好了但複習包做不出來：仍算上完，說明原因；再試一次只重做複習包', () => withHome({}, async (home) => {
  const id = await home.start('季風');
  await home.whenStatus(id, 'ready');
  const blocked = path.join(home.lessonDir(id), 'review.html');
  fs.mkdirSync(path.join(blocked, 'x'), { recursive: true }); // 同名的資料夾：檔案換不進去
  const page = await resume(home, id);
  await end(page).click();
  await page.getByText('重點整理寫好了，但複習包沒有做成。').waitFor();
  assert.deepEqual([(await home.lesson(id)).status, await download(page).count()], ['done', 0]);
  fs.rmSync(blocked, { recursive: true });
  await again(page).click();
  await download(page).waitFor();
  assert.equal(home.teacher.of('final').length, 1, '不用再叫老師');
}));

const again = (page) => page.getByRole('button', { name: '再試一次' });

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
    turn: (call) => stop(call, [write('half', '<p>寫到一半</p>', 'board', '白板')], () => call.commands([write('rest', '<p>接著寫</p>', 'board', '白板'), choices()])),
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

test('T38 兩個分頁回答同一題，或停在舊題的分頁在新回合開始後才回答：都只算一次，後者顯示已經答過', async () => {
  const hold = gate();
  await withHome({ teacher: { async turn(call) {
    const n = home0.teacher.of('turn').length;
    if (n === 3) { call.commands([write('t3', '<p>第三塊</p>', 'board')]); await hold.wait(); return call.commands([choices()]); }
    call.commands(plainTurn(n));
  } } }, async (home) => {
    home0 = home;
    const id = await home.start('季風');
    await home.whenStatus(id, 'ready');
    const pages = [await resume(home, id), await resume(home, id)];
    // 兩邊的回答同時送到
    const both = gate();
    let ready = 0;
    const statuses = [];
    for (const page of pages) {
      page.on('response', (r) => { if (r.url().endsWith('/events')) statuses.push(r.status()); });
      await page.route('**/events', async (route) => {
        if (++ready === 2) both.open();
        await both.wait();
        await route.continue();
      });
    }
    await Promise.all(pages.map((p, i) => p.locator('.wb-choice').nth(i).click()));
    const note = (page) => page.getByText('這一題已經答過了').waitFor().then(() => page);
    const loser = await Promise.any(pages.map(note));
    await Promise.all(pages.map((p) => item(p, 't2').waitFor()));
    assert.deepEqual(statuses.toSorted(), [200, 409]);
    await Promise.all(pages.map((p) => p.locator('.wb-choice').first().waitFor()));
    const answers = () => events(home.lessonDir(id)).filter((e) => e.type === 'choice').map((e) => e.forTurn);
    assert.deepEqual(answers(), [1]);
    assert.equal(home.teacher.of('turn').length, 2);

    // 這個分頁的回答晚到：另一邊已經讓老師開始寫第 3 回合
    const late = gate();
    const winner = pages.find((p) => p !== loser);
    await Promise.all(pages.map((p) => p.unroute('**/events')));
    await loser.getByText('這一題已經答過了').waitFor({ state: 'detached' });
    await loser.route('**/events', async (route) => { await late.wait(); await route.continue(); });
    await loser.locator('.wb-choice').first().click();
    await winner.locator('.wb-choice').first().click();
    await item(winner, 't3').waitFor();
    late.open();
    await note(loser);
    hold.open();
    await home.whenStatus(id, 'ready');
    await loser.locator('.wb-choice').first().waitFor();
    assert.deepEqual(answers(), [1, 2]);
    assert.equal(home.teacher.of('turn').length, 3);
  });
});

test('T39 課堂紀錄超過 6 萬字：老師仍收到較舊回合的板書文字、學習者的話與答題結果，而且寫得完下一回合', () => withHome({ teacher: {
  turn: (call) => call.commands(plainTurn(home0.teacher.of('turn').length === 1 ? 1 : 99)),
} }, async (home) => {
  home0 = home;
  const id = await home.start('季風');
  await home.whenStatus(id, 'ready');
  const dir = home.lessonDir(id);
  const OLD = 30;
  const add = (file, list) => fs.appendFileSync(path.join(dir, file), list.map((x) => `${JSON.stringify(x)}\n`).join(''));
  await home.restart(undefined, () => {
    let { seq } = events(dir).at(-1) ?? { seq: 0 };
    for (let n = 1; n <= OLD; n++) {
      const at = { timestamp: new Date().toISOString(), turn: n, name: 'learner_said' };
      add('events.jsonl', [{ seq: ++seq, ...at, type: 'chat', text: `第 ${n} 個疑問` }, { seq: ++seq, ...at, type: 'choice', text: `選了答案${n}`, about: 'quiz', forTurn: n, optionIndex: 0 }]);
      const turn = [
        { do: 'say', words: `對錯${n}。${'說'.repeat(200)}口白${n}。${'說'.repeat(2500)}` },
        { do: 'note', html: `<p>舊板書${n}</p>`, id: `old${n}`, board: 'board', place: 'body' },
        { do: 'ask', options: [`選了答案${n}`, '另一個'], about: 'quiz' },
      ];
      add('commands.jsonl', turn.map((c, i) => ({ ...c, turn: n + 1, n: i, closing: false })));
    }
    const file = path.join(dir, 'home.json');
    fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), handledSeq: seq }));
  });
  assert.equal((await post(home, id, { kind: 'answer', turn: OLD + 1, optionIndex: 0 })).status, 200);
  const l = await home.whenStatus(id, 'ready');
  assert.deepEqual([l.turns, l.error], [OLD + 2, null]);
  const { prompt } = home.teacher.of('turn')[1];
  const log = prompt.slice(prompt.indexOf('課堂紀錄：'), prompt.lastIndexOf('【工作：'));
  assert.ok(log.length <= 61_000, `紀錄有 ${log.length} 字`);
  for (let n = 1; n <= OLD; n++) for (const text of [`舊板書${n}<`, `第 ${n} 個疑問`, `"text":"選了答案${n}"`]) assert.ok(log.includes(text) || log.includes(text.replace('<', '\n')), `還在：${text}`);
  for (let n = 1; n < OLD; n++) assert.ok(log.includes(`對錯${n + 1}。`), `第 ${n} 題對不對還在`);
  assert.ok(!log.includes('口白1。'), '較舊的講稿省略');
  assert.ok(log.includes(`口白${OLD}。`), '最近的完整保留');
  assert.ok(asked(home.teacher.of('turn')[1]).includes(`選了答案${OLD}`));
}));
