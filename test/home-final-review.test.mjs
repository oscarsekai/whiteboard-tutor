// 整包審查找到的問題（票 08）：測試名稱以那張票的項目編號開頭。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import { createCanvas } from '@napi-rs/canvas';
import { events, newLesson, plan as planWith, PLAN_PARTS, sendTurn } from './helpers.mjs';
import { startServer } from './server-helpers.mjs';
import { addModel, asked, attach, closeBrowser, COMMAND_TEACHER, contract, fakeComputer, plainTurn, until, withHome, withModel } from './home-helpers.mjs';

after(closeBrowser);

const ANSWER = '100000 × 0.01ms = 1s';
const HIDDEN = '老師程式的訊息可能寫著解答，下課前不顯示。';
const post = (home, id, event) => home.api('POST', `/api/lessons/${id}/events`, event);
const item = (page, id) => page.locator(`[data-id="${id}"]`);
const homeFile = (home, id) => path.join(home.lessonDir(id), 'home.json');
const edit = (file, change) => fs.writeFileSync(file, JSON.stringify(change(JSON.parse(fs.readFileSync(file, 'utf8')))));
const makeDefault = async (home, id) => assert.equal((await home.api('PUT', '/api/teachers/default', { id })).status, 200);
const terminalLesson = (home, title = '終端機的課') => {
  const dir = newLesson(home.h, title);
  sendTurn(home.h, dir, plainTurn(1));
  return { dir, id: path.basename(dir) };
};
/** 上完一堂課，再繼續上並問一題，等老師答完。 */
const goOn = async (home, id) => {
  await post(home, id, { kind: 'end' });
  await home.whenStatus(id, 'done');
  await post(home, id, { kind: 'reopen' });
  assert.equal((await post(home, id, { kind: 'ask', type: 'chat', text: '再講一次' })).status, 200);
  return home.whenStatus(id, 'ready');
};

// ---- X1 解題課下課前，停下來的原因裡沒有解答 ----
const noAnswer = async (home, id, code) => {
  const res = await home.api('GET', `/api/lessons/${id}`);
  assert.deepEqual(res.json.lesson.error, { code, detail: HIDDEN });
  assert.ok(!res.text.includes(ANSWER), 'API');
  assert.ok(!fs.readFileSync(homeFile(home, id), 'utf8').includes(ANSWER), '存檔');
};

test('X1 解題課：老師程式把教案印到標準錯誤就結束，連標題都沒印到，停下來的原因也沒有解答；其他課照常顯示', () => withHome({}, async (home) => {
  const printed = PLAN_PARTS.完整解答;
  home.teacher.handlers.turn = (call) => { call.stderr(printed); call.exit(1); };
  const id = await home.start('作業', { mode: 'homework' });
  await home.whenStatus(id, 'not_ready');
  await noAnswer(home, id, 'crashed');
  const page = await home.page(`/lessons/${id}`);
  await page.getByText(HIDDEN).waitFor();

  const other = await home.start('Redis');
  assert.ok((await home.whenStatus(other, 'not_ready')).error.detail.includes(ANSWER));
}));

test('X1b 解題課：模型 API 把收到的內容放進錯誤訊息，或老師吐出不帶標題的解答，都不會送出', () => withModel({}, async (home, service) => {
  home.teacher.handlers.turn = (call) => call.say(`答案是 ${ANSWER}\n`);
  const said = await home.start('作業', { mode: 'homework' });
  await home.whenStatus(said, 'not_ready');
  await noAnswer(home, said, 'no_content');

  await makeDefault(home, (await addModel(home, service)).id);
  const id = await home.start('作業', { mode: 'homework' });
  await home.whenStatus(id, 'ready');
  service.refuse = { status: 400, body: `bad request: ${ANSWER}` };
  await post(home, id, { kind: 'ask', type: 'chat', text: '然後呢' });
  const { error } = await home.whenStatus(id, 'interrupted');
  await noAnswer(home, id, error.code);
}));

contract('X1c 解題課：自己填的指令出錯時（start）也不送出它印的內容', async () => {
  const pc = fakeComputer();
  const file = pc.plant('bin/teacher.sh', COMMAND_TEACHER.replace("*)\necho", '*) echo "$prompt" >&2; exit 1 ;;\nnever)\necho'));
  fs.chmodSync(file, 0o755);
  await withHome({ h: pc.h, agents: [] }, async (home) => {
    const made = await home.api('POST', '/api/teachers', { kind: 'command', name: '我的指令', command: { file } });
    await makeDefault(home, made.json.id);
    const id = await home.start('作業', { mode: 'homework' });
    await home.whenStatus(id, 'not_ready');
    await noAnswer(home, id, 'start');
  });
});

test('X1d 解題課：存檔裡的原因帶著解答也不送出；下課之後的原因看得到，再繼續上又收起來', () => withHome({}, async (home) => {
  const id = await home.start('作業', { mode: 'homework' });
  await home.whenStatus(id, 'ready');
  edit(homeFile(home, id), (h) => ({ ...h, phase: 'interrupted', error: { code: 'crashed', detail: ANSWER } }));
  assert.equal((await home.lesson(id)).error.detail, HIDDEN);

  home.teacher.handlers.final = (call) => { call.stderr(`收尾時壞了 ${ANSWER}`); call.exit(1); };
  await post(home, id, { kind: 'end' });
  assert.match((await home.whenStatus(id, 'done')).error.detail, /收尾時壞了/);
  await post(home, id, { kind: 'reopen' });
  assert.equal((await home.lesson(id)).error.detail, HIDDEN);
}));

// ---- X2 ----
test('X2 再繼續上並發問之後，網頁上仍下載得到上一次的複習包', () => withHome({}, async (home) => {
  const id = await home.start('季風');
  await home.whenStatus(id, 'ready');
  await goOn(home, id);
  const page = await home.page(`/lessons/${id}`);
  const saving = page.waitForEvent('download');
  await page.getByRole('link', { name: '下載上一次的複習包' }).click();
  const saved = fs.readFileSync(await (await saving).path(), 'utf8');
  assert.ok(saved.includes('重點整理') && !saved.includes('第 2 塊板書'));
}));

// ---- X3 從網頁接續終端機的課 ----
/** 在終端機的白板頁匯入一張圖和一個網址，再關掉白板 server。 */
const importThere = async (home, dir, { image = true, url = 'https://example.com/a' } = {}) => {
  const server = await startServer(home.h, dir);
  try {
    if (image) assert.equal((await fetch(`${server.url}material/file?name=${encodeURIComponent('照片.png')}`, { method: 'POST', body: createCanvas(20, 20).toBuffer('image/png') })).status, 200);
    if (url) assert.equal((await fetch(new URL('material/url', server.url), { method: 'POST', body: JSON.stringify({ url }) })).status, 200);
  } finally {
    await server.stop();
  }
};

test('X3 接續終端機的課：老師讀不到的教材先說是哪幾份，確認了才繼續，之後不再問', () => withModel({}, async (home, service) => {
  await makeDefault(home, (await addModel(home, service)).id);
  const { dir, id } = terminalLesson(home);
  await importThere(home, dir);
  const written = () => service.requests.filter((r) => r.includes('【工作：寫下一回合】')).length;
  for (const event of [{ kind: 'retry' }, { kind: 'ask', type: 'chat', text: '這張圖在講什麼' }]) {
    const res = await post(home, id, event);
    assert.deepEqual([res.status, res.json.error.code, res.json.error.items.map((i) => [i.name, i.reason])], [409, 'confirm', [['照片.png', 'image'], ['https://example.com/a', 'url']]], event.kind);
  }
  assert.equal(written(), 0);
  assert.ok(!events(dir).some((e) => e.text === '這張圖在講什麼'), '沒確認就沒有送出');
  assert.equal((await post(home, id, { kind: 'retry', confirmed: true })).status, 200);
  await home.whenStatus(id, 'ready');
  assert.equal(written(), 1);
  assert.equal((await post(home, id, { kind: 'ask', type: 'chat', text: '然後呢' })).status, 200, '確認過就不再問');
}));

test('X3b 接續終端機的課：不確認也能直接結束；換成讀得到的老師就不用確認', () => withModel({}, async (home, service) => {
  const { id: model } = await addModel(home, service);
  await makeDefault(home, model);
  const one = terminalLesson(home);
  await importThere(home, one.dir, { image: false });
  assert.equal((await post(home, one.id, { kind: 'end' })).status, 200);
  await home.whenStatus(one.id, 'done');

  const two = terminalLesson(home, '另一堂');
  await importThere(home, two.dir, { image: false });
  assert.equal((await post(home, two.id, { kind: 'retry' })).json.error.code, 'confirm');
  assert.equal((await home.api('PATCH', `/api/lessons/${two.id}`, { teacher: { sourceId: 'claude' } })).status, 200);
  assert.equal((await post(home, two.id, { kind: 'retry' })).status, 200);
  await home.whenStatus(two.id, 'ready');
}));

test('X3c 接續終端機的課：還沒回應過的網址補進教案，終端機老師回應過的不再補', () => withHome({}, async (home) => {
  const { dir, id } = terminalLesson(home);
  await importThere(home, dir, { image: false, url: 'https://example.com/old' });
  sendTurn(home.h, dir, plainTurn(2));
  await importThere(home, dir, { image: false, url: 'https://example.com/new' });
  await post(home, id, { kind: 'retry' });
  await home.whenStatus(id, 'ready');
  assert.equal(home.teacher.of('revise_plan').length, 1);
  const work = asked(home.teacher.of('revise_plan')[0]);
  assert.ok(work.includes('https://example.com/new') && !work.includes('https://example.com/old'));
}));

test('X3d 畫面：按繼續上課先列出讀不到的教材；關掉就停在原地，確認才接著上；打字發問也一樣，取消時字還在', () => withModel({}, async (home, service) => {
  await makeDefault(home, (await addModel(home, service)).id);
  const { dir, id } = terminalLesson(home);
  await importThere(home, dir);
  const page = await home.page(`/lessons/${id}`);
  const go = page.getByRole('button', { name: '繼續上課' });
  const dialog = page.getByRole('dialog', { name: '老師讀不到這些教材' });
  await go.click();
  await dialog.getByText('照片.png（看不懂圖）').waitFor();
  await dialog.getByText('https://example.com/a（打不開網頁）').waitFor();
  await dialog.getByRole('button', { name: '關閉' }).click();
  await go.waitFor();
  await go.click();
  await dialog.getByRole('button', { name: '還是要繼續' }).click();
  await home.whenStatus(id, 'ready');
  await page.locator('.wb-choice').first().waitFor();

  const other = terminalLesson(home, '另一堂');
  await importThere(home, other.dir, { image: false });
  sendTurn(home.h, other.dir, plainTurn(2));
  const second = await home.page(`/lessons/${other.id}`);
  await second.getByRole('button', { name: '繼續上課' }).click();
  await second.locator('.wb-choice').first().waitFor();
  const input = second.locator('.wb-input input');
  await input.fill('這一頁在講什麼');
  await input.press('Enter');
  const ask = second.getByRole('dialog', { name: '老師讀不到這些教材' });
  await ask.getByRole('button', { name: '關閉' }).click();
  await until(async () => await input.inputValue() === '這一頁在講什麼', '字放回來');
  await input.press('Enter');
  await ask.getByRole('button', { name: '還是要繼續' }).click();
  await until(() => events(other.dir).some((e) => e.text === '這一頁在講什麼'), '送出了');
  await until(async () => await input.inputValue() === '', '字不留在輸入框');
  await home.whenStatus(other.id, 'ready');
}));

// ---- X4 ----
contract('X4 自己填的指令：參數寫成 --file=路徑，檔案內容變了，之前的測試結果就不算', async () => {
  const pc = fakeComputer();
  const file = pc.plant('bin/teacher.sh', COMMAND_TEACHER);
  fs.chmodSync(file, 0o755);
  const conf = pc.plant('bin/conf.txt', '第一版\n');
  await withHome({ h: pc.h, agents: [] }, async (home) => {
    const { id } = (await home.api('POST', '/api/teachers', { kind: 'command', name: '我的指令', command: { file, args: [`--file=${conf}`, '--n=3'] } })).json;
    assert.equal((await home.api('POST', `/api/teachers/${id}/test`, {})).json.check.ok, true);
    const check = async () => (await home.api('GET', '/api/teachers')).json.sources.find((s) => s.id === id).check;
    assert.ok(await check());
    fs.writeFileSync(conf, '第二版\n');
    assert.equal(await check(), null);
  });
});

// ---- X5 存檔壞掉 ----
const BROKEN = '存檔讀不出來，可能壞了。執行 npm start 的終端機裡寫了是哪一個檔。';
test('X5 存檔少了欄位、不是 JSON：回 500，終端機說得出是哪個檔；課程頁顯示原因，不一直重連', () => withHome({}, async (home) => {
  const id = await home.start('季風');
  await home.whenStatus(id, 'ready');
  const teachers = path.join(home.h.home, 'teachers.json');
  const files = [
    [homeFile(home, id), (text) => { const h = JSON.parse(text); delete h.phase; return JSON.stringify(h); }],
    [teachers, (text) => { const t = JSON.parse(text); delete t.sources; return JSON.stringify(t); }],
    [homeFile(home, id), () => '{壞掉'], [path.join(home.lessonDir(id), 'events.jsonl'), () => '壞掉\n'], [path.join(home.lessonDir(id), 'lesson.json'), () => '{"format":2}'],
  ];
  for (const [file, damage] of files) {
    const good = fs.readFileSync(file, 'utf8');
    fs.writeFileSync(file, damage(good));
    const before = home.run.output().length;
    for (const target of [`/api/lessons/${id}`, `/api/lessons/${id}/stream`]) {
      const res = await home.api('GET', target);
      assert.deepEqual([res.status, res.json?.error.code], [500, 'broken_file'], `${path.basename(file)} ${target}`);
      assert.ok(!res.text.includes(home.h.home), '回應沒有電腦上的路徑');
    }
    await until(() => home.run.output().slice(before).includes(file), `說出 ${file}`);
    const page = await home.page(`/lessons/${id}`);
    await page.getByText(BROKEN).waitFor();
    let streams = 0;
    page.on('request', (r) => { if (r.url().includes('/stream')) streams += 1; });
    await new Promise((r) => setTimeout(r, 1500));
    assert.equal(streams, 0, '沒有再連');
    await page.context().close();
    fs.writeFileSync(file, good);
  }
  assert.equal((await home.api('POST', '/api/teachers', { kind: 3 })).json.error.code, 'invalid', '送錯資料照樣是 400');
}));

// ---- X6 ----
test('X6 在網頁再繼續上的課，終端機 end 真的下課；再執行一次回最後那一筆', () => withHome({}, async (home) => {
  const id = await home.start('作業', { mode: 'homework' });
  await home.whenStatus(id, 'ready');
  await goOn(home, id);
  const dir = home.lessonDir(id);
  const end = () => JSON.parse(home.h.run(['end', dir]).stdout).seq;
  const seq = end();
  assert.deepEqual([events(dir).at(-1).name, events(dir).at(-1).seq], ['lesson_ended', seq]);
  assert.equal(end(), seq);
  assert.equal(events(dir).filter((e) => e.name === 'lesson_ended').length, 2);
  assert.equal((await home.lesson(id)).status, 'done');
  assert.ok((await home.api('GET', `/api/lessons/${id}`)).json.blueprint.includes(ANSWER), '下課了就看得到解答');
}));

// ---- X7 ----
test('X7 讀不到老師設定檔時說出錯，不當成第一次使用；之後存檔也不會蓋掉原本的來源與 key', { skip: process.getuid?.() === 0 && 'root 什麼都讀得到' }, () => withModel({}, async (home, service) => {
  await addModel(home, service, { api: { provider: 'compatible', baseUrl: service.url, key: 'fake-key-1234' } });
  const file = path.join(home.h.home, 'teachers.json');
  const before = fs.readFileSync(file, 'utf8');
  fs.chmodSync(file, 0o000);
  assert.equal((await home.api('GET', '/api/teachers')).status, 500);
  assert.equal((await home.api('POST', '/api/teachers', { kind: 'api', name: '新的', model: 'm', api: { provider: 'compatible', baseUrl: service.url } })).status, 500);
  assert.equal((await home.api('PUT', '/api/teachers/default', { id: 'claude' })).status, 500);
  fs.chmodSync(file, 0o600);
  assert.equal(fs.readFileSync(file, 'utf8'), before);
  assert.ok(home.run.output().includes(file));
}));

// ---- X8 ----
test('X8 複習包沒有本機路徑：開課時的教材路徑不放，教案「查證來源」的路徑只留檔名，網址照舊；首頁下載與終端機匯出都是', () => withHome({}, async (home) => {
  const folder = path.join(home.h.home, '私人 資料夾');
  fs.mkdirSync(folder);
  const note = path.join(folder, '筆記.txt');
  fs.writeFileSync(note, '內容');
  const { dir } = JSON.parse(home.h.run(['new', '--title', '帶教材的課', '--source', note]).stdout);
  const plan = planWith({ 查證來源: ['https://redis.io/docs/', note, `https://a.test/x_(1)/y.html、${note} 第 3 頁`, '~/someone/講義.pdf', 'file:///home/someone/c.pdf', 'C:\\Users\\someone\\d.pdf'].join('\n') });
  assert.equal(home.h.run(['plan', dir, '-'], { input: plan }).status, 0);
  sendTurn(home.h, dir, plainTurn(1));
  home.h.run(['end', dir]);
  sendTurn(home.h, dir, plainTurn(2).slice(0, 2), { final: true });
  const exported = fs.readFileSync(home.h.run(['export', dir]).stdout.trim(), 'utf8');
  const downloaded = (await home.api('GET', `/api/lessons/${path.basename(dir)}/review`)).text;
  for (const review of [exported, downloaded]) {
    const data = JSON.parse(/id="wb-data">(.*?)<\/script>/s.exec(review)[1]);
    assert.ok(!review.includes(home.h.home) && !review.includes('私人') && !review.includes('someone'));
    assert.deepEqual(/## 查證來源\n([^#]*)/.exec(data.blueprint)[1].trim().split('\n'), ['https://redis.io/docs/', '筆記.txt', 'https://a.test/x_(1)/y.html、筆記.txt 第 3 頁', '講義.pdf', 'c.pdf', 'd.pdf']);
    assert.match(review, /<title>[^<]*帶教材的課/);
  }
  assert.ok(fs.readFileSync(path.join(dir, 'blueprint.md'), 'utf8').includes(note), '課程資料夾裡的教案不變');
}));

// ---- Y1 ----
test('Y1 被網頁接手或再繼續上的課：終端機 export 說明原因、停掉白板 server 也不蓋掉上一次的複習包；下課之後照常', () => withHome({}, async (home) => {
  const id = await home.start('作業', { mode: 'homework' });
  await home.whenStatus(id, 'ready');
  await goOn(home, id);
  const dir = home.lessonDir(id);
  const review = () => fs.readFileSync(path.join(dir, 'review.html'), 'utf8');
  const last = review();
  assert.ok(last.includes(ANSWER));
  const refused = home.h.run(['export', dir]);
  assert.deepEqual([refused.status, refused.stdout], [1, '']);
  assert.match(refused.stderr, /再繼續上/);
  const server = await startServer(home.h, dir);
  assert.equal((await server.stop()).code, 0);
  assert.equal(review(), last);

  assert.equal(home.h.run(['end', dir]).status, 0);
  assert.equal(home.h.run(['export', dir]).status, 0);
  assert.ok(review().includes('第 2 塊板書'));

  const taken = terminalLesson(home, '接手的課');
  const there = await startServer(home.h, taken.dir);
  assert.equal((await home.api('POST', `/api/lessons/${taken.id}/takeover`, {})).status, 200);
  await there.exited;
  assert.equal(fs.existsSync(path.join(taken.dir, 'review.html')), false);
  assert.match(home.h.run(['export', taken.dir]).stderr, /已經被網頁接手/);
}));

// ---- Y2 ----
test('Y2 開課時同一份教材送兩次只算一份；途中失敗不留下課，教材還能再用', { skip: process.getuid?.() === 0 && 'root 什麼都搬得動' }, () => withHome({}, async (home) => {
  const one = attach(home, { kind: 'text', name: '一.txt', text: '第一份' });
  const id = await home.start('季風', { materialIds: [one, one] });
  assert.deepEqual((await home.whenStatus(id, 'ready')).materials.map((m) => m.name), ['一.txt']);

  const ids = [attach(home, { kind: 'text', name: '二.txt', text: '第二份' }), attach(home, { kind: 'text', name: '三.txt', text: '第三份' })];
  const stuck = path.join(home.h.home, 'materials', ids[1]);
  fs.chmodSync(stuck, 0o500);
  const body = { topic: '洋流', mode: 'topic', materialIds: ids };
  assert.equal((await home.api('POST', '/api/lessons', body)).status, 500);
  assert.deepEqual((await home.api('GET', '/api/lessons')).json.lessons.map((l) => l.id), [id]);
  fs.chmodSync(stuck, 0o700);
  const again = await home.api('POST', '/api/lessons', body);
  assert.equal(again.status, 201);
  assert.equal((await home.whenStatus(again.json.id, 'ready')).materials.length, 2);
}));

// ---- Y3 ----
test('Y3 上課送出失敗：通行證失效、連不到時說出原因，字放回輸入框', () => withHome({}, async (home) => {
  const id = await home.start('季風');
  await home.whenStatus(id, 'ready');
  const page = await home.page(`/lessons/${id}`);
  await page.getByRole('button', { name: '繼續上課' }).click();
  await page.locator('.wb-choice').first().waitFor();
  const input = page.locator('.wb-input input');
  const fails = async (text) => {
    await input.fill('為什麼？');
    await input.press('Enter');
    await page.locator('.wb-status', { hasText: text }).waitFor();
    await until(async () => await input.inputValue() === '為什麼？', '字放回來');
  };
  const cookies = await page.context().cookies();
  await page.context().clearCookies();
  await fails('這個分頁的通行證失效了，請在終端機再執行一次 npm start');
  await page.context().addCookies(cookies);
  await home.run.stop();
  await fails('連不到白板家教，請確認終端機裡的程式還在跑');
}));

test('X5b 老師寫到一半時狀態檔壞了：首頁還在，其他課照常；修好之後重新啟動接得回來', () => withHome({}, async (home) => {
  const id = await home.start('季風');
  await home.whenStatus(id, 'ready');
  const file = homeFile(home, id);
  const good = fs.readFileSync(file, 'utf8');
  home.teacher.handlers.turn = async (call) => {
    fs.writeFileSync(file, '{壞掉');
    await home.teacher.defaults.turn(call);
  };
  await post(home, id, { kind: 'ask', type: 'chat', text: '為什麼' });
  await until(() => home.run.output().includes(file), '終端機說出是哪個檔');
  delete home.teacher.handlers.turn;
  await home.whenStatus(await home.start('洋流'), 'ready');
  await home.restart('SIGTERM', () => fs.writeFileSync(file, good));
  assert.equal((await home.lesson(id)).title, '季風');
}));

test('X5c 狀態檔少了可以沒有的欄位：一樣打得開、接著上', () => withHome({}, async (home) => {
  const id = await home.start('季風');
  await home.whenStatus(id, 'ready');
  edit(homeFile(home, id), ({ unconfirmed: _new, ...old }) => old);
  assert.equal((await home.lesson(id)).status, 'ready');
  assert.equal((await post(home, id, { kind: 'answer', turn: 1, optionIndex: 0 })).status, 200);
  assert.equal((await home.whenStatus(id, 'ready')).turns, 2);
}));

// ---- 這張票的審查找到的 ----
test('X3e 匯入教材與發問同時等確認：只問一次，兩件都送出，之後照常能送', () => withModel({}, async (home, service) => {
  await makeDefault(home, (await addModel(home, service)).id);
  const { dir, id } = terminalLesson(home);
  await importThere(home, dir, { image: false });
  sendTurn(home.h, dir, plainTurn(2));
  const page = await home.page(`/lessons/${id}`);
  await page.getByRole('button', { name: '繼續上課' }).click();
  await page.locator('.wb-choice').first().waitFor();
  // 兩個請求都回「要確認」之後才一起交給網頁
  const held = [];
  await page.route(/\/api\/(materials|lessons\/[^/]+\/events)$/, async (route) => {
    if (held.length >= 2) return route.continue();
    const mine = { route, response: route.fetch() };
    held.push(mine);
    if (held.length < 2) return;
    for (const { route: r, response } of held) await r.fulfill({ response: await response });
  });
  await page.locator('input[type=file]').setInputFiles({ name: 'b.txt', mimeType: 'text/plain', buffer: Buffer.from('補充內容') });
  const input = page.locator('.wb-input input');
  await until(() => held.length === 1, '匯入送出');
  await input.fill('同時問的');
  await input.press('Enter');
  await page.getByRole('dialog', { name: '老師讀不到這些教材' }).getByRole('button', { name: '還是要繼續' }).click();
  await until(() => { const e = events(dir); return e.some((x) => x.text === '同時問的') && e.some((x) => x.material?.name === 'b.txt'); }, '兩件都送出');
  await home.whenStatus(id, 'ready');
  assert.equal((await home.lesson(id)).materials.length, 2);
}));

test('X5d 狀態檔壞了：終端機子命令說得出是哪個檔；首頁清單照常，終端機寫出是哪個檔、不重複', () => withHome({}, async (home) => {
  const id = await home.start('季風');
  await home.whenStatus(id, 'ready');
  const file = homeFile(home, id);
  fs.writeFileSync(file, '{壞掉');
  for (const args of [['export', home.lessonDir(id)], ['end', home.lessonDir(id)], ['say', home.lessonDir(id), '嗨']]) {
    const r = home.h.run(args);
    assert.deepEqual([r.status, r.stdout], [1, ''], args[0]);
    assert.ok(r.stderr.includes(file) && !/\n +at /.test(r.stderr), r.stderr);
  }
  const before = home.run.output().length;
  for (let i = 0; i < 3; i++) assert.equal((await home.api('GET', '/api/lessons')).json.unreadable, 1);
  assert.equal(home.run.output().slice(before).split(file).length - 1, 1);
}));

test('X5e 課堂紀錄最後一行寫到一半：打得開，從網頁或終端機再寫也不會壞', () => withHome({}, async (home) => {
  const { dir, id } = terminalLesson(home);
  for (const name of ['events.jsonl', 'commands.jsonl']) fs.appendFileSync(path.join(dir, name), '{"seq":99,"na');
  assert.equal((await home.lesson(id)).status, 'ready');
  assert.equal((await post(home, id, { kind: 'ask', type: 'chat', text: '從網頁問' })).status, 200);
  assert.equal((await home.whenStatus(id, 'ready')).turns, 2);
  for (const name of ['events.jsonl', 'commands.jsonl']) fs.appendFileSync(path.join(dir, name), '{"seq":99,"na');
  assert.equal(home.h.run(['say', dir, '從終端機問']).status, 0);
  sendTurn(home.h, dir, plainTurn(3));
  assert.equal((await home.lesson(id)).turns, 3);
}));

test('X5f 老師寫到一半時課程資料夾不能寫了：不會停在「正在寫」，恢復之後可以重試', { skip: process.getuid?.() === 0 && 'root 什麼都寫得進去' }, () => withHome({}, async (home) => {
  const id = await home.start('季風');
  await home.whenStatus(id, 'ready');
  const dir = home.lessonDir(id);
  home.teacher.handlers.turn = async (call) => {
    fs.chmodSync(dir, 0o500);
    await home.teacher.defaults.turn(call);
  };
  await post(home, id, { kind: 'ask', type: 'chat', text: '為什麼' });
  const stopped = await home.whenStatus(id, 'interrupted');
  assert.equal(stopped.error.code, 'crashed');
  fs.chmodSync(dir, 0o700);
  delete home.teacher.handlers.turn;
  assert.equal((await post(home, id, { kind: 'retry' })).status, 200);
  assert.deepEqual([(await home.whenStatus(id, 'ready')).turns, (await home.lesson(id)).error], [2, null]);
}));

test('X8b 複習包：路徑緊接在文字後、相對路徑後面有字、在括號裡、接在網址後，都只留檔名；分數與網址不變', () => withHome({}, async (home) => {
  const cases = [
    ['本機檔案/Users/someone/私人 夾/筆記.txt 第 3 頁', '本機檔案筆記.txt 第 3 頁'],
    ['someone/docs/a.txt 第 3 頁', 'a.txt 第 3 頁'],
    ['1. /opt/someone/b.txt', '1. b.txt'],
    ['- 重點（來源：/Users/someone/c.txt）', '- 重點（來源：c.txt）'],
    ['/srv/someone/d.txt', 'd.txt'],
    ['https://a.test/x(/Users/someone/e.txt)', 'https://a.test/x(e.txt)'],
    ['https://a.test/home/x.html 第 1/2 頁', 'https://a.test/home/x.html 第 1/2 頁'],
  ];
  const outline = '- 設定檔在 /etc/hosts，速度 1/2 km/h'; // 別的段落是課程內容，不動
  const dir = newLesson(home.h, '路徑', { plan: false });
  const plan = planWith({ 講解順序和配圖: outline, 查證來源: cases.map(([from]) => from).join('\n') });
  assert.equal(home.h.run(['plan', dir, '-'], { input: plan }).status, 0);
  const review = fs.readFileSync(home.h.run(['export', dir]).stdout.trim(), 'utf8');
  assert.ok(!review.includes('someone'));
  const shown = JSON.parse(/id="wb-data">(.*?)<\/script>/s.exec(review)[1]).blueprint;
  assert.equal(shown, planWith({ 講解順序和配圖: outline, 查證來源: cases.map(([, to]) => to).join('\n') }));
}));
