// 三個目的、補充問題、請學習者自己寫（write）：N1–N3、N6、N7。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { choices, commands, events, question, say, until } from '../helpers.mjs';
import { asked, plainTurn } from '../fake-teacher.mjs';
import { closeBrowser, withHome } from '../home-helpers.mjs';

after(closeBrowser);

const open = (home, more) => home.api('POST', '/api/lessons', { topic: 'TCP 期末考', ...more });

test('N2 備考選明天、解題選卡住：備課與回合都收得到；沒選也能開課', () => withHome({}, async (home) => {
  const cases = [
    [{ mode: 'exam', detail: 'tomorrow' }, /模式：備考（exam）\n什麼時候考：明天/],
    [{ mode: 'homework', detail: 'stuck' }, /模式：作業（homework）\n現在的狀況：算到一半卡住（detail：stuck）/],
  ];
  for (const [more, expected] of cases) {
    const from = home.teacher.calls.length;
    const { status, json } = await open(home, more);
    assert.equal(status, 201);
    await home.whenStatus(json.id, 'ready');
    const calls = home.teacher.calls.slice(from).filter((c) => c.step !== 'check');
    assert.deepEqual(calls.map((c) => c.step), ['plan', 'turn']);
    for (const c of calls) assert.match(c.prompt, expected);
  }
  const { json } = await open(home, { mode: 'exam' });
  await home.whenStatus(json.id, 'ready');
  assert.doesNotMatch(home.teacher.calls.at(-1).prompt, /\n什麼時候考：/);
}));

test('N2b 隔幾天再上：老師知道「明天」是開課那天說的', () => withHome({}, async (home) => {
  const { json: { id } } = await open(home, { mode: 'exam', detail: 'tomorrow' });
  await home.whenStatus(id, 'ready');
  const file = path.join(home.lessonDir(id), 'lesson.json');
  const head = JSON.parse(fs.readFileSync(file, 'utf8'));
  fs.writeFileSync(file, JSON.stringify({ ...head, createdAt: new Date(Date.now() - 3 * 86_400_000).toISOString() }));
  await home.api('POST', `/api/lessons/${id}/events`, { kind: 'answer', turn: 1, optionIndex: 0 });
  await home.whenStatus(id, 'ready');
  assert.match(home.teacher.of('turn').at(-1).prompt, /什麼時候考：明天（detail：tomorrow）。這是開課那天說的，已經過了 3 天/);
}));

test('N2c 老師收到的規則寫出三種教法：備考先出診斷題、解題從現在的狀況開始、請學習者寫', () => withHome({}, async (home) => {
  await home.whenStatus(await home.start('分數除法', { mode: 'homework', detail: 'check' }), 'ready');
  const [plan] = home.teacher.of('plan');
  const [turn] = home.teacher.of('turn');
  for (const { prompt } of [plan, turn]) {
    assert.match(prompt, /備考[^\n]*第一回合先出一題診斷題/);
    for (const detail of ['not_started', 'stuck', 'check', 'today', 'later']) assert.ok(prompt.includes(`\`${detail}\``), detail);
    assert.match(prompt, /每兩回合至少一次 `write`/);
    assert.match(prompt, /第一個錯的那一步/);
  }
  assert.match(turn.prompt, /`write`[^\n]*1–2 個/, '格式');
}));

test('N3 補充問題跟目的不合：400，沒有建立課程', () => withHome({}, async (home) => {
  for (const more of [
    { mode: 'topic', detail: 'today' },
    { mode: 'exam', detail: 'stuck' },
    { mode: 'homework', detail: 'tomorrow' },
    { mode: 'exam', detail: 'someday' },
    { mode: 'exam', detail: '' },
  ]) {
    const { status, json } = await open(home, more);
    assert.deepEqual([status, json.error.code], [400, 'invalid'], JSON.stringify(more));
  }
  assert.deepEqual((await home.api('GET', '/api/lessons')).json.lessons, []);
}));

const askToWrite = (n, options = ['先給我提示'], more = { task: '寫出你算到哪裡' }) => [
  say(`第 ${n} 回合開始`),
  question(`t${n}`, `<p>第 ${n} 題</p>`, 'board', '白板'),
  { ...choices(options, 'write'), ...more },
];
const box = (page) => page.getByRole('textbox', { name: '寫出你算到哪裡' });
const send = (page) => page.getByRole('button', { name: '交給老師' });
const WORK = 'x + 3 = 10\nx = 10 + 3\nx = 13';

test('N6 老師請學習者寫：面板說明要寫什麼；換行照留，送出後老師下一回合收得到全文；按退路也收得到', async () => {
  let n = 0;
  await withHome({ teacher: { turn: (call) => call.commands(askToWrite(++n)) } }, async (home) => {
    const { json: { id } } = await open(home, { mode: 'homework', detail: 'stuck' });
    await home.whenStatus(id, 'ready');
    const page = await home.page(`/lessons/${id}`);
    await page.getByRole('button', { name: '繼續上課' }).click();
    await box(page).waitFor();
    assert.equal(await page.getByRole('textbox').count(), 1, '只有一個地方可以打字');
    assert.equal(await page.getByRole('button', { name: '不知道' }).count(), 0);
    assert.equal(await send(page).isDisabled(), true);
    await box(page).click();
    for (const [i, line] of WORK.split('\n').entries()) {
      if (i) await page.keyboard.press('Enter');
      await page.keyboard.type(line);
    }
    await send(page).click();
    await until(() => home.teacher.of('turn').length === 2, '第 2 回合');
    assert.ok(asked(home.teacher.of('turn')[1]).includes(JSON.stringify(WORK).slice(1, -1)), '老師收到全文');
    const said = events(home.lessonDir(id)).at(-1);
    assert.deepEqual([said.type, said.text, said.forTurn], ['chat', WORK, 1]);
    assert.deepEqual((await home.lesson(id)).wrote, { 1: WORK });

    await page.getByRole('button', { name: /先給我提示/ }).click();
    await until(() => home.teacher.of('turn').length === 3, '第 3 回合');
    assert.match(asked(home.teacher.of('turn')[2]), /"text":"先給我提示","about":"write","forTurn":2,"optionIndex":0/);
    await box(page).waitFor();
    assert.equal(await box(page).inputValue(), '', '送出過的不留在框裡');
  });
});

test('N6b 沒送成：寫的字還在，可以再送；重新整理後一樣請學習者寫', () => withHome({ teacher: { turn: (call) => call.commands(askToWrite(1)) } }, async (home) => {
  const id = await home.start('一元一次方程式');
  await home.whenStatus(id, 'ready');
  const page = await home.page(`/lessons/${id}`);
  await page.getByRole('button', { name: '繼續上課' }).click();
  await box(page).fill(WORK);
  await page.route('**/events', (route) => route.abort());
  await send(page).click();
  await page.locator('.wb-status', { hasText: '連不到白板家教' }).waitFor();
  await box(page).waitFor();
  assert.equal(await box(page).inputValue(), WORK);
  await page.unroute('**/events');
  await page.reload();
  await page.getByRole('button', { name: '繼續上課' }).click();
  await box(page).fill(WORK);
  await box(page).press('ControlOrMeta+Enter');
  await until(() => home.teacher.of('turn').length === 2, '第 2 回合');
}));

test('N7 沒給退路或超過 2 個：請老師重寫那一條並說明；重播與複習包看得到當時寫了什麼', async () => {
  let n = 0;
  await withHome({ teacher: {
    turn: (call) => { n += 1; call.commands(n === 1 ? askToWrite(1, []) : n === 2 ? askToWrite(2, ['a', 'b', 'c']) : plainTurn(n)); },
    fix: (call) => call.commands(askToWrite(n).slice(-1)),
  } }, async (home) => {
    const id = await home.start('一元一次方程式');
    await home.whenStatus(id, 'ready');
    assert.match(asked(home.teacher.of('fix')[0]), /about 是 write 時 options 要 1–2 個/);
    await home.api('POST', `/api/lessons/${id}/events`, { kind: 'ask', type: 'chat', text: WORK, forTurn: 1 });
    await until(async () => (await home.lesson(id)).turns === 2, '第 2 回合');
    await home.whenStatus(id, 'ready');
    assert.match(asked(home.teacher.of('fix')[1]), /about 是 write 時 options 要 1–2 個/);
    assert.deepEqual(
      commands(home.lessonDir(id))
        .filter((c) => c.do === 'ask')
        .map((c) => [c.about, c.options]),
      [
        ['write', ['先給我提示']],
        ['write', ['先給我提示']],
      ],
    );
    await home.api('POST', `/api/lessons/${id}/events`, { kind: 'answer', turn: 2, optionIndex: 0 });
    await until(async () => (await home.lesson(id)).turns === 3, '第 3 回合');
    await home.api('POST', `/api/lessons/${id}/events`, { kind: 'ask', type: 'chat', text: '不是請我寫的回合', forTurn: 3 });
    await until(async () => (await home.lesson(id)).turns === 4, '第 4 回合');
    await home.whenStatus(id, 'ready');
    await home.api('POST', `/api/lessons/${id}/events`, { kind: 'end' });
    await home.whenStatus(id, 'done');

    const page = await home.page(`/lessons/${id}`);
    await page.getByRole('button', { name: '從頭重播' }).click();
    const replayed = async (p) => {
      const wrote = p.locator('.wb-wrote');
      await wrote.waitFor();
      assert.match(await wrote.innerText(), /寫出你算到哪裡/);
      assert.ok((await wrote.innerText()).includes(WORK), '換行照留');
      await p.locator('.wb-choice.is-chosen', { hasText: '先給我提示' }).waitFor();
      assert.equal(await p.getByRole('textbox').count(), 0, '只能看');
    };
    await replayed(page);
    const file = path.join(home.lessonDir(id), 'review.html');
    const review = await home.page();
    await review.goto(`${pathToFileURL(file).href}?cps=1000&wcps=1000`);
    await replayed(review);
  });
});

test('N7b 大框還沒出現時的發問不算「當時寫了什麼」，之後寫的才算', async () => {
  let n = 0;
  await withHome({ teacher: { turn: (call) => call.commands(askToWrite(++n)) } }, async (home) => {
    const id = await home.start('一元一次方程式');
    await home.whenStatus(id, 'ready');
    const page = await home.page(`/lessons/${id}?cps=1&wcps=1`, { fast: false });
    await page.getByRole('button', { name: '繼續上課' }).click();
    await page.getByPlaceholder('輸入訊息').fill('移項是什麼意思？');
    await page.getByPlaceholder('輸入訊息').press('Enter');
    await until(async () => (await home.lesson(id)).turns === 2, '第 2 回合');
    await home.whenStatus(id, 'ready');
    assert.deepEqual((await home.lesson(id)).wrote, {});
    await home.api('POST', `/api/lessons/${id}/events`, { kind: 'ask', type: 'chat', text: WORK, forTurn: 2 });
    await home.api('POST', `/api/lessons/${id}/events`, { kind: 'ask', type: 'chat', text: '再問一句', forTurn: 2 });
    assert.deepEqual((await home.lesson(id)).wrote, { 2: WORK });
  });
});

test('N6c 請學習者寫的面板不蓋掉老師這一回合寫的：逐行檢查的每一行都看得到；講稿跟要寫的重複時只留一次，其餘的還在', async () => {
  const lines = [
    'x + 3 = 10　對',
    '兩邊同時減 3　對',
    'x = 7　對',
    '2(x + 1) = 2x + 1　這裡錯了：2 也要乘到 1',
    '2x + 1 = 15　先不管',
    '2x = 14　先不管',
    'x = 7　先不管',
    '驗算對不上',
  ];
  let n = 0;
  const checked = [
    say('前三行都對。第 4 行開始出錯，2 沒有乘到 1，先不要急著寫。請從第 4 行重寫一次。'),
    question('check', `<h3>逐行檢查</h3><ol>${lines.map((l) => `<li>${l}</li>`).join('')}</ol>`, 'board'),
    { ...choices(['先給我提示', '帶我看第 4 行'], 'write'), task: '從第 4 行重寫一次' },
  ];
  await withHome({ teacher: { turn: (call) => {
    n += 1;
    call.commands(n === 1 ? [say('先寫出你算到哪裡。'), ...askToWrite(1).slice(1)] : checked);
  } } }, async (home) => {
    const { json: { id } } = await open(home, { mode: 'homework', detail: 'check' });
    await home.whenStatus(id, 'ready');
    const page = await home.page(`/lessons/${id}`, { width: 1440, height: 900 });
    await page.getByRole('button', { name: '繼續上課' }).click();
    await box(page).waitFor();
    const said = page.locator('.wb-transcript');
    assert.equal(await said.isVisible(), false, '整句都跟要寫的重複');
    await box(page).fill(WORK);
    await send(page).click();
    await page.getByRole('textbox', { name: '從第 4 行重寫一次' }).waitFor();
    assert.equal(await said.innerText(), '前三行都對。第 4 行開始出錯，2 沒有乘到 1，先不要急著寫。');
    await page.waitForTimeout(1300); // 鏡頭移完
    const { barsBottom, firstLineTop, lastLineBottom, dockTop } = await page.evaluate(() => {
      const rects = [...document.querySelectorAll('.wb-board li')].map((e) => e.getBoundingClientRect());
      return {
        barsBottom: document.querySelector('.wb-top-right').getBoundingClientRect().bottom,
        firstLineTop: rects[0].top,
        lastLineBottom: rects.at(-1).bottom,
        dockTop: document.querySelector('.wb-dock').getBoundingClientRect().top,
      };
    });
    assert.ok(firstLineTop >= barsBottom, `第一行沒有被捲走：${firstLineTop} >= ${barsBottom}`);
    assert.ok(lastLineBottom <= dockTop, `最後一行沒有被面板蓋住：${lastLineBottom} <= ${dockTop}`);
  });
});

test('N6d 意思相反、或同一句還說了別的，不算重複，講稿整句留著', async () => {
  const lines = ['先不要寫出你算到哪裡。先看圖。', '如果卡住了，寫出你算到哪裡，我們再一起看。'];
  let n = 0;
  await withHome(
    {
      teacher: {
        turn: (call) => {
          n += 1;
          call.commands([say(lines[n - 1]), ...askToWrite(n).slice(1)]);
        },
      },
    },
    async (home) => {
      const id = await home.start('一元一次方程式');
      await home.whenStatus(id, 'ready');
      const page = await home.page(`/lessons/${id}`);
      await page.getByRole('button', { name: '繼續上課' }).click();
      for (const line of lines) {
        await page.locator('.wb-transcript', { hasText: line.slice(0, 5) }).waitFor();
        await box(page).waitFor();
        assert.equal(await page.locator('.wb-transcript').innerText(), line);
        if (line === lines[0]) await page.getByRole('button', { name: /先給我提示/ }).click();
      }
    });
});
