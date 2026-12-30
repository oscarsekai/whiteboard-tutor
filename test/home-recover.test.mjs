// 老師寫錯、卡住、當掉時課接得回來：T24–T29、T31、T32、T101。
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { choices, commands, PLAN_PARTS, say, VALID_BLUEPRINT, write } from './helpers.mjs';
import { asked, closeBrowser, gate, openUpdates, plainTurn, until, withHome } from './home-helpers.mjs';

after(closeBrowser);

const item = (page, id) => page.locator(`[data-id="${id}"]`);
/** 存下來的指令，只留看得出是哪一條的部分。 */
const saved = (home, id) => commands(home.lessonDir(id)).map((c) => c.id ?? c.words ?? c.on ?? c.options);
let home0; // 讓假老師看得到目前這個首頁被叫了幾次
const bad = (id) => ({ ...write(id, '<p>放錯欄</p>', 'board'), place: 'nowhere' });

test('T24 第 3 條寫錯、第 4 條正確：前兩條先播，只重寫第 3 條，修好後照 3、4 的順序播', async () => {
  const [end, fixed] = [gate(), gate()];
  await withHome({ teacher: {
    async turn(call) { call.commands([write('a', '<p>第一塊</p>', 'board', '白板'), say('第二條'), bad('c'), write('d', '<p>第四塊</p>', 'board'), choices()]); await end.wait(); },
    async fix(call) { await fixed.wait(); call.commands([write('c', '<p>改好的第三塊</p>', 'board')]); },
  } }, async (home) => {
    const id = await home.start('季風');
    const page = await home.page(`/lessons/${id}`);
    await item(page, 'a').waitFor();
    await until(async () => (await home.lesson(id)).seen === 2, '前兩條播完');
    assert.deepEqual(saved(home, id), ['a', '第二條'], '第 4 條先擱著');
    end.open();
    const fix = await until(() => home.teacher.of('fix')[0], '請老師重寫');
    assert.match(asked(fix), /nowhere/);
    assert.doesNotMatch(asked(fix), /第四塊/);
    assert.equal(await item(page, 'd').count(), 0);
    fixed.open();
    await page.locator('.wb-choice').first().waitFor();
    assert.deepEqual(await page.locator('.wb-item').evaluateAll((els) => els.map((e) => e.dataset.id)), ['a', 'c', 'd']);
    assert.equal(await item(page, 'c').innerText(), '改好的第三塊');
    assert.deepEqual(saved(home, id), ['a', '第二條', 'c', 'd', ['繼續', '換個例子']]);
    assert.deepEqual([home.teacher.of('turn').length, home.teacher.of('fix').length], [1, 1]);
  });
});

const mark = (on, words) => ({ do: 'mark', on, words, with: 'marker', color: 'yellow' });

test('T25 重寫 2 次仍錯就跳過它和引用它的指令，其他照常；一回合合計不超過 3 次', () => withHome({ teacher: {
  turn: (call) => call.commands([write('a', '<p>第一塊</p>', 'board', '白板'), bad('x'), mark('x', '放錯欄'), say('照常講'), bad('y'), bad('z'), mark('y', '放錯欄'), write('b', '<p>最後一塊</p>', 'board'), choices()]),
  fix: (call) => call.commands([bad('換了名字')]),
} }, async (home) => {
  const id = await home.start('洋流');
  await home.whenStatus(id, 'ready');
  assert.deepEqual(saved(home, id), ['a', '照常講', 'b', ['繼續', '換個例子']]);
  const fixes = home.teacher.of('fix').map(asked);
  assert.equal(fixes.length, 3);
  assert.ok(fixes[0].includes('"x"'));
  assert.ok(fixes[2].includes('"y"'));
  assert.ok(fixes.every((p) => !p.includes('marker')));
  assert.equal((await home.lesson(id)).error, null);
}));

test('T25b 改寫舊板書的那一條跳過了：標記新字的跟著跳過，標記舊字的照常', () => withHome({ teacher: {
  turn: (call) => call.commands([write('a', '<p>舊的字</p>', 'board', '白板'), { ...bad('a'), html: '<p>新的字</p>' }, mark('a', '新的'), mark('a', '舊的'), choices()]),
  fix: (call) => call.say('我不會改\n'),
} }, async (home) => {
  const id = await home.start('洋流');
  await home.whenStatus(id, 'ready');
  assert.deepEqual(commands(home.lessonDir(id)).map((c) => c.words ?? c.do), ['note', '舊的', 'ask']);
  assert.equal(home.teacher.of('fix').length, 2, '只重寫改寫舊板書的那一條');
}));

test('T26 空行、程式碼框、說明文字直接忽略，沒有觸發重寫', () => withHome({ teacher: {
  turn: (call) => call.say(`好的，這是第一回合：\n\n\`\`\`jsonl\n${JSON.stringify(say('你好'))}\n\n  \n說明：下面是板書\n${JSON.stringify(write('a', '<p>板書</p>', 'board', '白板'))}\n${JSON.stringify(choices())}\n\`\`\`\n以上，希望有幫助！`),
} }, async (home) => {
  const id = await home.start('冰河');
  await home.whenStatus(id, 'ready');
  assert.deepEqual(saved(home, id), ['你好', 'a', ['繼續', '換個例子']]);
  assert.equal(home.teacher.of('fix').length, 0);
}));

test('T27 一般回合沒有選項時補上「繼續」「換個方式講」，按了接下一回合；收尾回合不補', () => withHome({ teacher: {
  turn: (call) => call.commands([write(`t${home0.teacher.of('turn').length}`, '<p>板書</p>', 'board', '白板')]),
} }, async (home) => {
  home0 = home;
  const id = await home.start('地震');
  const page = await home.page(`/lessons/${id}`);
  await page.locator('.wb-choice').first().waitFor();
  assert.deepEqual(await page.locator('.wb-choice-text').allInnerTexts(), ['繼續', '換個方式講']);
  await page.locator('.wb-choice').nth(1).click();
  await item(page, 't2').waitFor();
  assert.match(home.teacher.of('turn')[1].prompt, /"text":"換個方式講"/);
  await home.whenStatus(id, 'ready');
  await home.api('POST', `/api/lessons/${id}/events`, { kind: 'end' });
  await home.whenStatus(id, 'done');
  await item(page, 'summary').waitFor();
  const final = commands(home.lessonDir(id)).filter((c) => c.closing);
  assert.deepEqual(final.map((c) => c.do), ['say', 'note']);
  assert.equal(await page.locator('.wb-choice').count(), 0);
}));

const again = (page) => page.getByRole('button', { name: '再試一次' });
const BROKEN_PLAN = VALID_BLUEPRINT.replace(/## (從哪個問題開始|換個情境考你)\n.*\n\n/g, '');

test('T28 教案不合格：老師收到缺哪些段落並重寫；重寫 2 次仍不合格就是沒準備好，可以重試', async () => {
  let good = 2; // 第幾次開始寫對
  await withHome({ teacher: { plan: (call) => call.say(home0.teacher.of('plan').length >= good ? VALID_BLUEPRINT : BROKEN_PLAN) } }, async (home) => {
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
  await withHome({ teacher: { turn: (call) => (talk ? call.say('抱歉，這個主題我需要更多資訊。\n') : call.commands(plainTurn(home0.teacher.of('turn').length))) } }, async (home) => {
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

test('T101b 每一條都不能用：一樣算失敗，顯示老師寫了什麼', () => withHome({ teacher: {
  turn: (call) => call.commands([bad('x')]),
  fix: (call) => call.commands([bad('x')]),
} }, async (home) => {
  const page = await home.page(`/lessons/${await home.start('霧')}`);
  await page.getByText('老師沒有寫出板書。').waitFor();
  assert.match(await page.locator('main').innerText(), /放錯欄/);
}));

test('T101c 只有選項能用：沒有內容可以選，一樣算失敗；重試會重新寫', () => withHome({ teacher: {
  turn: (call) => (home0.teacher.of('turn').length === 1 ? call.commands([bad('x'), choices()]) : call.commands(plainTurn(2))),
  fix: (call) => call.commands([bad('x')]),
} }, async (home) => {
  home0 = home;
  const id = await home.start('雪');
  const page = await home.page(`/lessons/${id}`);
  await page.getByText('老師沒有寫出板書。').waitFor();
  assert.deepEqual(commands(home.lessonDir(id)), []);
  await again(page).click();
  await item(page, 't2').waitFor();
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
