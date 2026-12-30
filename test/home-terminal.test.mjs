// 跟終端機的課共存：T58、T67、T68、T99。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import { choices, commands, events, jsonl, newLesson, sendTurn, say, VALID_BLUEPRINT, write } from './helpers.mjs';
import { postEvent, startServer } from './server-helpers.mjs';
import { asked, closeBrowser, gate, openUpdates, plainTurn, until, withHome } from './home-helpers.mjs';

after(closeBrowser);
const servers = [];
after(() => servers.forEach((s) => s.child.kill('SIGKILL'))); // 測試中途失敗時也不留下
/** 在終端機開這堂課的白板 server。 */
const serve = async (h, dir) => {
  const server = await startServer(h, dir);
  servers.push(server);
  return server;
};

const item = (page, id) => page.locator(`[data-id="${id}"]`);
const post = (home, id, event) => home.api('POST', `/api/lessons/${id}/events`, event);
const listed = async (home, id) => (await home.api('GET', '/api/lessons')).json.lessons.find((l) => l.id === id);
/** 在終端機開一堂課，上完第一回合。 */
const terminalLesson = (home, title = '終端機的課') => {
  const dir = newLesson(home.h, title);
  sendTurn(home.h, dir, plainTurn(1));
  return { dir, id: path.basename(dir) };
};
/** 強制結束白板 server，像當掉一樣留下 server.json。 */
const crash = async (server) => {
  server.child.kill('SIGKILL');
  await server.exited;
};
const typeIn = (home, dir, text) => assert.equal(home.h.run(['say', dir, text]).status, 0);

test('T58 終端機開的課在首頁看得到，沒有查證標示；可以直接回答，由預設的老師接著上', () => withHome({}, async (home) => {
  const { dir, id } = terminalLesson(home);
  const before = fs.readdirSync(dir).sort();
  const l = await listed(home, id);
  assert.deepEqual([l.title, l.status], ['終端機的課', 'ready']);
  const view = await home.lesson(id);
  assert.deepEqual([view.verified, view.seen, view.total, view.answered], [null, 3, 3, false]);
  assert.deepEqual(fs.readdirSync(dir).sort(), before, '只是看，不會多出檔案');
  assert.equal((await post(home, id, { kind: 'answer', turn: 1, optionIndex: 0 })).status, 200);
  const now = await home.whenStatus(id, 'ready');
  assert.deepEqual([now.turns, now.verified, now.teacher.sourceId], [2, null, (await home.api('GET', '/api/teachers')).json.defaultId]);
  assert.match(home.teacher.of('turn')[0].prompt, /第 1 塊板書/);
}));

test('T58b 終端機的課在那邊問過、還沒回答：接續時老師先回答那一題；回答過的不再回答', () => withHome({}, async (home) => {
  const { dir, id } = terminalLesson(home);
  typeIn(home, dir, '回答過的問題');
  sendTurn(home.h, dir, plainTurn(2));
  typeIn(home, dir, '還沒回答的問題');
  assert.equal((await home.lesson(id)).owesTurn, true);
  assert.equal((await post(home, id, { kind: 'retry' })).status, 200);
  assert.equal((await home.whenStatus(id, 'ready')).turns, 3);
  const work = asked(home.teacher.of('turn')[0]);
  assert.ok(work.includes('還沒回答的問題') && !work.includes('回答過的問題'));
  assert.equal((await home.lesson(id)).owesTurn, false);
  assert.equal((await post(home, id, { kind: 'retry' })).json.error.code, 'bad_status');
}));

test('T67 正在終端機上課：標示出來並給白板頁的網址；從網頁送事件、改名、換老師、刪除都被拒絕，課程沒有改變', () => withHome({}, async (home) => {
  const { dir, id } = terminalLesson(home);
  const server = await serve(home.h, dir);
  try {
    const l = await listed(home, id);
    assert.deepEqual([l.status, l.terminalUrl], ['terminal', `http://localhost:${server.port}/`]);
    assert.equal((await fetch(l.terminalUrl)).status, 200);
    const files = () => fs.readdirSync(dir).sort().map((f) => [f, fs.statSync(path.join(dir, f)).isFile() ? fs.readFileSync(path.join(dir, f), 'utf8') : null]);
    const before = files();
    const refused = [
      ...[{ kind: 'answer', turn: 1, optionIndex: 0 }, { kind: 'ask', type: 'chat', text: '在網頁問' }, { kind: 'end' }, { kind: 'retry' }, { kind: 'reopen' }].map((e) => ['POST', `/api/lessons/${id}/events`, e]),
      ['PATCH', `/api/lessons/${id}`, { title: '新名字' }], ['PATCH', `/api/lessons/${id}`, { tutor: 'fixer' }], ['PATCH', `/api/lessons/${id}`, { teacher: { sourceId: 'claude' } }], ['DELETE', `/api/lessons/${id}`],
    ];
    for (const [method, target, body] of refused) {
      const res = await home.api(method, target, body);
      assert.deepEqual([res.status, res.json?.error.code], [409, 'terminal'], `${method} ${JSON.stringify(body)}`);
    }
    assert.deepEqual(files(), before);
    typeIn(home, dir, '終端機照常能寫');
  } finally {
    await server.stop();
  }
}));

test('T67b 改名：清單與課程都是新名字；空白名字不能存', () => withHome({}, async (home) => {
  const { id } = terminalLesson(home);
  const stream = openUpdates(home, id);
  await until(() => stream.updates.some((u) => u.type === 'state'), '接上推送');
  const res = await home.api('PATCH', `/api/lessons/${id}`, { title: '  新的名字 ' });
  assert.deepEqual([res.status, res.json.title], [200, '新的名字']);
  assert.equal((await listed(home, id)).title, '新的名字');
  await until(() => stream.updates.some((u) => u.lesson?.title === '新的名字'), '開著的頁面收到新名字');
  stream.close();
  const blank = await home.api('PATCH', `/api/lessons/${id}`, { title: ' \n ' });
  assert.deepEqual([blank.status, blank.json.error.code], [400, 'empty_title']);
  assert.equal((await listed(home, id)).title, '新的名字');
}));

test('T68 終端機的白板 server 當掉：不再標示，可以從網頁接續；網頁正在寫時終端機寫入會報錯，寫完又可以', async () => {
  const hold = gate();
  await withHome({ teacher: { async turn(call) {
    call.commands([write('web', '<p>網頁的老師寫的</p>', 'board')]);
    await hold.wait();
    call.commands([choices()]);
  } } }, async (home) => {
    const { dir, id } = terminalLesson(home);
    const server = await serve(home.h, dir);
    const stream = openUpdates(home, id);
    await until(() => stream.updates.some((u) => u.lesson?.status === 'terminal'), '開著的頁面看得到在終端機上課');
    sendTurn(home.h, dir, [say('在終端機寫的'), choices()], { part: false });
    await crash(server);
    assert.ok(fs.existsSync(path.join(dir, 'server.json')));
    const l = await listed(home, id);
    assert.deepEqual([l.status, l.terminalUrl], ['ready', null]);
    await until(() => stream.updates.findLast((u) => u.type === 'state').lesson.status === 'ready', '開著的頁面自己換回來');
    assert.deepEqual(stream.updates.filter((u) => u.type === 'command').map((u) => u.index), [1, 2, 3, 4, 5], '終端機新寫的也收到，不重複');
    stream.close();

    assert.equal((await post(home, id, { kind: 'ask', type: 'chat', text: '從網頁問' })).status, 200);
    await until(() => commands(dir).some((c) => c.id === 'web'), '網頁的老師開始寫');
    const before = [events(dir).length, fs.readFileSync(path.join(dir, 'blueprint.md'), 'utf8')];
    for (const [args, input] of [[['turn', dir, '-'], jsonl(plainTurn(9))], [['say', dir, '終端機插話']], [['tutor', dir, 'fixer']], [['plan', dir, '-'], VALID_BLUEPRINT.replace('Redis 為什麼快', '別的')], [['end', dir]], [['serve', dir]]]) {
      const r = home.h.run(args, { input });
      assert.deepEqual([r.status, r.stdout], [1, ''], args[0]);
      assert.match(r.stderr, /網頁那邊的老師正在寫這堂課/, args[0]);
    }
    assert.deepEqual([events(dir).length, fs.readFileSync(path.join(dir, 'blueprint.md'), 'utf8')], before);
    hold.open();
    await home.whenStatus(id, 'ready');
    typeIn(home, dir, '寫完之後');
  });
});

test('T68b 網頁開的課改在終端機上：當掉後從網頁接續，終端機回答過的問題不再回答', () => withHome({}, async (home) => {
  const id = await home.start('季風');
  await home.whenStatus(id, 'ready');
  const dir = home.lessonDir(id);
  const server = await serve(home.h, dir);
  typeIn(home, dir, '終端機回答過的');
  sendTurn(home.h, dir, plainTurn(2));
  await crash(server);
  assert.deepEqual([(await home.lesson(id)).status, (await home.lesson(id)).owesTurn], ['ready', false]);
  await post(home, id, { kind: 'ask', type: 'chat', text: '網頁問的' });
  assert.equal((await home.whenStatus(id, 'ready')).turns, 3);
  const work = asked(home.teacher.of('turn')[1]);
  assert.ok(work.includes('網頁問的') && !work.includes('終端機回答過的'));
}));

test('T68c 網頁寫到一半中斷，終端機接著上完那一回合又上了一回合：回到網頁是可以繼續，不是中斷', async () => {
  let broken = true;
  await withHome({ teacher: { turn(call) {
    if (!broken) return call.commands(plainTurn(4));
    call.commands([write('half', '<p>寫到一半</p>', 'board', '白板')]);
    call.exit(3);
  } } }, async (home) => {
    const id = await home.start('季風');
    await home.whenStatus(id, 'interrupted');
    broken = false;
    const dir = home.lessonDir(id);
    sendTurn(home.h, dir, [choices()]);
    const half = await home.lesson(id);
    assert.deepEqual([half.status, half.error], ['ready', null], '那一回合有人寫完了');
    typeIn(home, dir, '終端機回答過的');
    sendTurn(home.h, dir, plainTurn(2));
    const l = await home.lesson(id);
    assert.deepEqual([l.status, l.turns, l.owesTurn], ['ready', 2, false]);
    await post(home, id, { kind: 'answer', turn: 2, optionIndex: 0 });
    assert.equal((await home.whenStatus(id, 'ready')).turns, 3);
    assert.ok(!asked(home.teacher.of('turn')[1]).includes('終端機回答過的'));
  });
});

test('T68d 終端機只寫了回合的前段就當掉：接續時老師從後面接著寫同一回合', () => withHome({ teacher: { turn: (call) => call.commands([write('later', '<p>後段</p>', 'board'), choices()]) } }, async (home) => {
  const { dir, id } = terminalLesson(home);
  typeIn(home, dir, '為什麼？');
  sendTurn(home.h, dir, [write('part', '<p>前段</p>', 'board')], { part: true });
  assert.equal((await home.lesson(id)).owesTurn, true);
  assert.equal((await post(home, id, { kind: 'retry' })).status, 200);
  assert.equal((await home.whenStatus(id, 'ready')).turns, 2);
  assert.match(asked(home.teacher.of('turn')[0]), /為什麼？/);
  assert.deepEqual(commands(dir).filter((c) => c.turn === 2).map((c) => c.id ?? c.do), ['part', 'later', 'ask']);
}));

test('T68e 首頁重新啟動時課正在終端機上：不替它寫；終端機結束後可以從網頁重試', async () => {
  const hold = gate();
  await withHome({ teacher: { async turn(call) {
    if (/課名：[甲乙]課/.test(call.prompt)) { await hold.wait(); }
    call.commands(plainTurn(1));
  } } }, async (home) => {
    const { dir, id } = terminalLesson(home, '排隊的課');
    await home.start('甲課');
    await home.start('乙課');
    await until(() => home.teacher.of('turn').length === 2, '兩堂都在寫');
    await post(home, id, { kind: 'ask', type: 'chat', text: '排隊中的問題' });
    assert.equal((await home.lesson(id)).queued, true);
    let server;
    await home.restart('SIGKILL', async () => { server = await serve(home.h, dir); });
    hold.open();
    await home.whenStatus(await home.start('丙課'), 'ready');
    assert.equal((await home.lesson(id)).status, 'terminal');
    assert.ok(!home.teacher.calls.some((c) => c.prompt.includes('排隊中的問題')));
    await server.stop();
    assert.equal((await home.lesson(id)).status, 'interrupted');
    assert.equal((await post(home, id, { kind: 'retry' })).status, 200);
    await home.whenStatus(id, 'ready');
    assert.ok(home.teacher.calls.some((c) => c.prompt.includes('排隊中的問題')));
  });
});

for (const terminalStays of [false, true]) {
  test(`T68f 排隊中的問題在首頁關掉時由終端機答完${terminalStays ? '，首頁開起來時終端機還開著' : ''}：重新啟動後不再回答`, async () => {
    const hold = gate();
    await withHome({ teacher: { async turn(call) {
      if (/課名：[甲乙]課/.test(call.prompt)) await hold.wait();
      call.commands(plainTurn(1));
    } } }, async (home) => {
      const { dir, id } = terminalLesson(home, '排隊的課');
      await home.start('甲課');
      await home.start('乙課');
      await until(() => home.teacher.of('turn').length === 2, '兩堂都在寫');
      await post(home, id, { kind: 'ask', type: 'chat', text: '排隊中的問題' });
      let server;
      await home.restart('SIGTERM', async () => {
        server = await serve(home.h, dir);
        sendTurn(home.h, dir, plainTurn(2));
        if (!terminalStays) await server.stop();
      });
      hold.open();
      await home.whenStatus(await home.start('丙課'), 'ready');
      if (terminalStays) await server.stop();
      const l = await home.lesson(id);
      assert.deepEqual([l.status, l.turns, l.owesTurn, l.error], ['ready', 2, false, null]);
      assert.ok(!home.teacher.calls.some((c) => c.prompt.includes('排隊中的問題')));
    });
  });
}

test('T68g 中斷的課在終端機下課：回到網頁是上完了，沒寫重點整理時可以重試收尾', () => withHome({ teacher: { turn(call) {
  call.commands([write('half', '<p>寫到一半</p>', 'board', '白板')]);
  call.exit(3);
} } }, async (home) => {
  const id = await home.start('季風');
  await home.whenStatus(id, 'interrupted');
  const server = await serve(home.h, home.lessonDir(id));
  await postEvent(server.url, { name: 'lesson_ended' });
  await server.stop();
  const l = await home.lesson(id);
  assert.deepEqual([l.status, l.closeFailed, l.hasReview], ['done', true, true]);
  const page = await home.page(`/lessons/${id}`);
  await page.getByText('課程上完了，但重點整理沒有寫成。按「再試一次」請老師補寫。').waitFor();
  await page.getByRole('button', { name: '再試一次' }).click();
  await item(page, 'summary').waitFor();
  const closed = await home.whenStatus(id, 'done');
  assert.deepEqual([closed.closeFailed, home.teacher.of('final').length], [false, 1]);
}));

test('T68h 終端機當掉時還在畫的插圖：從網頁打開時重畫，畫不成就說沒畫成', () => withHome({}, async (home) => {
  const { dir, id } = terminalLesson(home);
  fs.appendFileSync(path.join(dir, 'commands.jsonl'), jsonl([{ do: 'show', as: 'picture', id: 'pic', describe: '季風', board: 'board', turn: 1, n: 3, closing: false }]));
  fs.writeFileSync(path.join(dir, 'assets.json'), JSON.stringify({ 'pic-t1': { id: 'pic', turn: 1, status: 'pending' } }));
  const page = await home.page(`/lessons/${id}`);
  await item(page, 'pic').getByText('插圖沒畫成').waitFor();
}));

test('T67c 首頁的時區跟終端機不同：一樣認得出正在終端機上課', () => withHome({ env: { TZ: 'America/New_York' } }, async (home) => {
  const { dir, id } = terminalLesson(home);
  await serve(home.h, dir);
  assert.equal((await home.lesson(id)).status, 'terminal');
}));

test('設計 T53 直接打開沒有格式版本的課：頁面說明格式不支援', () => withHome({}, async (home) => {
  const id = await home.start('以前的課');
  await home.whenStatus(id, 'ready');
  const file = path.join(home.lessonDir(id), 'lesson.json');
  const { format: _format, ...head } = JSON.parse(fs.readFileSync(file, 'utf8'));
  fs.writeFileSync(file, JSON.stringify(head));
  await home.restart();
  const page = await home.page(`/lessons/${id}`);
  await page.getByText('這堂課的格式不支援').waitFor({ timeout: 10_000 });
}));

test('T67d 開著的課讀不出來了：頁面說明打不開，不會停在舊的樣子', () => withHome({}, async (home) => {
  const { dir, id } = terminalLesson(home);
  const page = await home.page(`/lessons/${id}`);
  await item(page, 't1').waitFor();
  fs.writeFileSync(path.join(dir, 'events.jsonl'), '壞掉了\n');
  await page.getByText('存檔讀不出來，可能壞了。執行 npm start 的終端機裡寫了是哪一個檔。').waitFor();
}));

test('T67、T99 畫面：首頁標出正在終端機上課並連到那個白板頁；接手要確認，之後先請老師回答再接著上', () => withHome({ teacher: { turn: (call) => call.commands(plainTurn(2)) } }, async (home) => {
  const { dir, id } = terminalLesson(home);
  const page = await home.page();
  const entry = page.getByRole('listitem').filter({ hasText: '終端機的課' });
  await page.getByRole('link', { name: '接著上 終端機的課' }).waitFor();
  const board = await home.page(`/lessons/${id}`); // 開著的頁面會自己換成提示
  await board.getByRole('button', { name: '繼續上課' }).waitFor();
  const server = await serve(home.h, dir);
  typeIn(home, dir, '終端機問的，還沒回答');
  await board.getByRole('heading', { name: '正在終端機上課' }).waitFor();
  assert.equal(await board.locator('.wb-root').count(), 0);
  await entry.getByText('正在終端機上課').waitFor();
  const url = `http://localhost:${server.port}/`;
  assert.equal(await entry.getByRole('link', { name: '終端機的課' }).getAttribute('href'), url);
  await entry.getByRole('link', { name: '終端機的課' }).click();
  await item(page, 't1').waitFor();
  assert.equal(page.url(), url);

  assert.equal(await board.getByRole('link', { name: '打開那邊的白板' }).getAttribute('href'), url);
  await board.getByRole('button', { name: '從網頁接手' }).click();
  const dialog = board.getByRole('dialog', { name: '從網頁接手這堂課？' });
  await dialog.getByRole('button', { name: '關閉' }).click();
  await dialog.waitFor({ state: 'detached' });
  assert.equal((await home.lesson(id)).status, 'terminal', '沒有確認就不接手');
  await board.getByRole('button', { name: '從網頁接手' }).click();
  await dialog.getByRole('button', { name: '確定接手' }).click();
  await board.getByText('老師還沒回答上次的問題').waitFor();
  await server.exited;
  assert.equal(home.teacher.of('turn').length, 0);
  await board.getByRole('button', { name: '繼續上課' }).click();
  await item(board, 't2').waitFor();
  await board.locator('.wb-choice').first().waitFor();
  assert.match(asked(home.teacher.of('turn')[0]), /終端機問的，還沒回答/);
  const again = await home.page();
  await again.getByRole('link', { name: '接著上 終端機的課' }).waitFor();
  assert.equal(await again.getByText('正在終端機上課').count(), 0);
}));

test('T58 畫面：終端機的課停在最後、沒有查證標示，按繼續上課就能回答', () => withHome({ teacher: { turn: (call) => call.commands(plainTurn(2)) } }, async (home) => {
  const { id } = terminalLesson(home);
  const page = await home.page(`/lessons/${id}`);
  await item(page, 't1').waitFor();
  await page.getByText('上次上到第 1 回合').waitFor();
  assert.equal(await page.getByText('上網查證').count(), 0);
  await page.getByRole('button', { name: '繼續上課' }).click();
  await page.locator('.wb-choice').first().click();
  await item(page, 't2').waitFor();
}));

const takeover = (home, id) => home.api('POST', `/api/lessons/${id}/takeover`, {});

test('T99 從網頁接手：終端機的白板 server 結束，可以從網頁繼續上課；之後終端機寫入與重開都報錯', () => withHome({}, async (home) => {
  const { dir, id } = terminalLesson(home);
  assert.deepEqual([(await takeover(home, id)).status, (await takeover(home, id)).json.error.code], [409, 'not_terminal']);
  const server = await serve(home.h, dir);
  await postEvent(server.url, { name: 'learner_said', type: 'chat', text: '還沒回答的' });
  const res = await takeover(home, id);
  assert.equal(res.status, 200);
  assert.deepEqual([res.json.status, res.json.takenOver, res.json.owesTurn, res.json.seen], ['ready', true, true, 3]);
  assert.deepEqual(await server.exited, { code: 0, signal: null });
  for (const [args, input] of [[['turn', dir, '-'], jsonl(plainTurn(9))], [['say', dir, '終端機插話']], [['tutor', dir, 'fixer']], [['plan', dir, '-'], VALID_BLUEPRINT], [['end', dir]], [['serve', dir]]]) {
    const r = home.h.run(args, { input });
    assert.deepEqual([r.status, r.stdout], [1, ''], args[0]);
    assert.match(r.stderr, /已經被網頁接手/, args[0]);
  }
  await post(home, id, { kind: 'retry' });
  assert.equal((await home.whenStatus(id, 'ready')).turns, 2);
  assert.match(asked(home.teacher.of('turn')[0]), /還沒回答的/);
}));

test('T99b 接手還沒開始教的課：變成沒準備好，重試就備課；終端機匯入的教材老師收得到', () => withHome({}, async (home) => {
  const dir = newLesson(home.h, '剛開的課', { plan: false });
  const id = path.basename(dir);
  assert.deepEqual([(await home.lesson(id)).status, (await home.api('DELETE', `/api/lessons/${id}`)).json.error.code], ['terminal_preparing', 'terminal']);
  const server = await serve(home.h, dir);
  await fetch(`${server.url}material/file?name=${encodeURIComponent('筆記.txt')}`, { method: 'POST', body: '季風是風向隨季節改變' });
  assert.equal((await takeover(home, id)).json.status, 'not_ready');
  await post(home, id, { kind: 'retry' });
  await home.whenStatus(id, 'ready');
  assert.match(home.teacher.of('plan')[0].prompt, /季風是風向隨季節改變/);
}));

test('T99c 網頁開的課在終端機匯入教材：接手後老師收得到，只收一次', () => withHome({}, async (home) => {
  const id = await home.start('季風');
  await home.whenStatus(id, 'ready');
  const server = await serve(home.h, home.lessonDir(id));
  await fetch(`${server.url}material/file?name=${encodeURIComponent('筆記.txt')}`, { method: 'POST', body: '終端機匯入的內容' });
  assert.equal((await takeover(home, id)).status, 200);
  await post(home, id, { kind: 'retry' });
  await home.whenStatus(id, 'ready');
  assert.match(home.teacher.of('turn')[1].prompt, /終端機匯入的內容/);
  assert.deepEqual((await home.lesson(id)).materials.map((m) => m.name), ['筆記.txt']);
}));

test('T99d 程序編號被別的程式用走了：不算正在終端機上課，也不會停掉那個程式', () => withHome({}, async (home) => {
  const mine = terminalLesson(home);
  const other = terminalLesson(home, '另一堂課');
  const server = await serve(home.h, other.dir);
  try {
    fs.writeFileSync(path.join(mine.dir, 'server.json'), JSON.stringify({ port: server.port, pid: server.child.pid, startedAt: new Date(Date.now() - 3_600_000).toISOString() }));
    assert.equal((await home.lesson(mine.id)).status, 'ready');
    assert.equal((await takeover(home, mine.id)).json.error.code, 'not_terminal');
    assert.equal((await home.lesson(other.id)).status, 'terminal');
  } finally {
    await server.stop();
  }
}));
