// 結束課程：收尾、重點整理、複習包，做不到時的說明與重試。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import { commands, events, write } from '../helpers.mjs';
import { chromium } from 'playwright';
import { closeBrowser, openUpdates, withHome } from '../home-helpers.mjs';
import { gate, until } from '../fake-teacher.mjs';
import { item, post, resume, end, download, again } from './lesson-page-helpers.mjs';

after(closeBrowser);
let home0; // 讓假老師看得到目前這個首頁被叫了幾次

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
    assert.deepEqual(
      [(await home.api('GET', `/api/lessons/${id}/review`)).status, (await home.api('GET', `/api/lessons/${id}/review`)).json.error.code],
        [409, 'no_review']);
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
    : [{ do: 'say', words: '今天學到這些' }, { ...write('path', '<p>打勾</p>', 'board'), place: 'recap' },
      write('summary', '<p>重點整理</p>', 'no_such_board')]),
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
