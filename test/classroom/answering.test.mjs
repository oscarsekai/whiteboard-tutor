// 兩個分頁回答同一題，以及很長的課堂紀錄。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import { choices, events, gate, write } from '../helpers.mjs';
import { asked, plainTurn } from '../fake-teacher.mjs';
import { closeBrowser, withHome } from '../home-helpers.mjs';
import { item, post, resume } from './lesson-page-helpers.mjs';

after(closeBrowser);
let home0; // 讓假老師看得到目前這個首頁被叫了幾次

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
      add('events.jsonl',
        [{ seq: ++seq, ...at, type: 'chat', text: `第 ${n} 個疑問` },
          { seq: ++seq, ...at, type: 'choice', text: `選了答案${n}`, about: 'quiz', forTurn: n, optionIndex: 0 }]);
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
  for (let n = 1; n <= OLD; n++) for (const text of [`舊板書${n}<`, `第 ${n} 個疑問`, `"text":"選了答案${n}"`]) assert.ok(log.includes(text)
    || log.includes(text.replace('<', '\n')), `還在：${text}`);
  for (let n = 1; n < OLD; n++) assert.ok(log.includes(`對錯${n + 1}。`), `第 ${n} 題對不對還在`);
  assert.ok(!log.includes('口白1。'), '較舊的講稿省略');
  assert.ok(log.includes(`口白${OLD}。`), '最近的完整保留');
  assert.ok(asked(home.teacher.of('turn')[1]).includes(`選了答案${OLD}`));
}));
