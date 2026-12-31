// 老師寫錯的指令：只重寫那一條，不行就跳過，都不能用才算失敗。
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { choices, commands, gate, say, until, write } from '../helpers.mjs';
import { asked, plainTurn } from '../fake-teacher.mjs';
import { closeBrowser, withHome } from '../home-helpers.mjs';
import { again, bad, item, saved } from './recover-helpers.mjs';

after(closeBrowser);
let home0; // 讓假老師看得到目前這個首頁被叫了幾次

test('T24 第 3 條寫錯、第 4 條正確：前兩條先播，只重寫第 3 條，修好後照 3、4 的順序播', async () => {
  const [end, fixed] = [gate(), gate()];
  await withHome({ teacher: {
    async turn(call) {
      call.commands([write('a', '<p>第一塊</p>', 'board', '白板'), say('第二條'), bad('c'), write('d', '<p>第四塊</p>', 'board'), choices()]);
        await end.wait(); },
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
  turn: (call) =>
    call.commands(
      [write('a', '<p>第一塊</p>', 'board', '白板'), bad('x'), mark('x', '放錯欄'), say('照常講'), bad('y'), bad('z'), mark('y', '放錯欄'),
        write('b', '<p>最後一塊</p>', 'board'), choices()]),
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
  turn: (call) =>
    call.commands(
      [write('a', '<p>舊的字</p>', 'board', '白板'), { ...bad('a'), html: '<p>新的字</p>' }, mark('a', '新的'), mark('a', '舊的'), choices()]),
  fix: (call) => call.say('我不會改\n'),
} }, async (home) => {
  const id = await home.start('洋流');
  await home.whenStatus(id, 'ready');
  assert.deepEqual(commands(home.lessonDir(id)).map((c) => c.words ?? c.do), ['note', '舊的', 'ask']);
  assert.equal(home.teacher.of('fix').length, 2, '只重寫改寫舊板書的那一條');
}));

test('T26 空行、程式碼框、說明文字直接忽略，沒有觸發重寫', () => withHome({ teacher: {
  turn: (call) =>
    call.say(`好的，這是第一回合：\n\n\`\`\`jsonl\n${JSON.stringify(say('你好'))}\n\n  \n說明：下面是板書\n${
      JSON.stringify(write('a', '<p>板書</p>', 'board', '白板'))}\n${JSON.stringify(choices())}\n\`\`\`\n以上，希望有幫助！`),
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
