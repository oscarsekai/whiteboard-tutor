// 選老師與自訂老師的畫面：首頁的對話框、上課頁左下角的選單、共用的表單：設計 T18–T36、T64。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import { DEFAULT_TUTOR } from '../lib/shared/rules.mjs';
import { choices, sleep, say, VALID_BLUEPRINT, write } from './helpers.mjs';
import { addModel, closeBrowser, contract, gate, until, withHome, withModel } from './home-helpers.mjs';

after(closeBrowser);

const GRANNY = { name: '阿嬤', how: '講話慢慢來，常常說「你看喔」。', color: '#f3c9c0' };
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const alert = (scope, text) => scope.getByRole('alert').filter({ hasText: text });
const chosen = (page) => page.getByRole('button', { name: /^換老師：/ });
const list = (page) => page.getByRole('dialog', { name: '選老師' });
const form = (page) => page.getByRole('dialog', { name: /^(自訂老師|修改.*)$/ });
const nameBox = (page) => form(page).getByRole('textbox', { name: /^名字/ });
const howBox = (page) => form(page).getByRole('textbox', { name: /^怎麼講話/ });
const trial = (page) => form(page).getByRole('button', { name: /試講/ });
const save = (page) => form(page).getByRole('button', { name: /^存起來/ });
const gone = (locator) => locator.waitFor({ state: 'detached' });
const add = async (home, more = {}) => (await home.api('POST', '/api/tutors', { formId: `api-${more.name ?? ''}`, ...GRANNY, ...more })).json;
const prefs = async (home) => (await home.api('GET', '/api/preferences')).json;
const own = async (home) => (await prefs(home)).tutors.filter((t) => t.mine).map((t) => t.name);

/** 從首頁打開新增的表單。 */
async function openNew(page) {
  await chosen(page).click();
  await button(list(page), '＋ 自訂老師').click();
  await form(page).waitFor();
}
/** 從首頁打開這一位的修改表單。 */
async function openEdit(page, name) {
  await chosen(page).click();
  await button(list(page), `修改 ${name}`).click();
  await form(page).waitFor();
}
const fill = async (page, { name, how }) => {
  await nameBox(page).fill(name);
  await howBox(page).fill(how);
};

contract('設計 T28 試講失敗、檢查沒過、講太久：畫面寫出這一次的原因，打的字還在，仍然可以存', () => withHome({ times: 'voice=700' }, async (home) => {
  const page = await home.page();
  await openNew(page);
  await fill(page, GRANNY);
  const fails = async (...reasons) => {
    await trial(page).click();
    for (const r of reasons) await alert(form(page), r).waitFor();
  };
  home.teacher.handlers.check = (call) => call.say('不照格式\n');
  await fails('檢查 AI 時沒有通過', '沒通過「寫得出白板的格式」：只收到 0 條白板指令');
  delete home.teacher.handlers.check;
  home.teacher.handlers.voice = (call) => { call.stderr('something odd happened'); call.exit(1); };
  await fails('something odd happened');
  home.teacher.handlers.voice = (call) => { call.stderr('usage limit reached'); call.exit(1); };
  await fails('這個帳號的額度用完了');
  assert.doesNotMatch(await alert(form(page), '額度用完').innerText(), /再試一次|usage limit/, '再試也一樣，不叫學習者再試');
  home.teacher.handlers.voice = () => {};
  await fails('它沒有回答');
  home.teacher.handlers.voice = (call) => call.closed;
  await fails('講太久了');
  assert.deepEqual([await nameBox(page).inputValue(), await howBox(page).inputValue()], [GRANNY.name, GRANNY.how]);
  await save(page).click();
  await button(page, '換老師：阿嬤').waitFor();
}));

test('設計 T18、T19、T20、T22 新增一位：五位內建的在前、範例可以直接填、空白或太長不能存；存好就選這位，重新整理與重開 server 都還在', () => withHome({}, async (home) => {
  const page = await home.page();
  await chosen(page).click();
  assert.deepEqual(await list(page).locator('b').allInnerTexts(), ['文老師', '小道', '偵探', '廚師', '修理師傅']);
  assert.equal(await list(page).getByRole('button').nth(5).innerText(), '＋ 自訂老師', '最後是新增');
  await button(list(page), '＋ 自訂老師').click();
  assert.ok(await save(page).isDisabled(), '都空白');
  await button(form(page), '阿嬤').click();
  assert.equal(await nameBox(page).inputValue(), '阿嬤');
  assert.match(await howBox(page).inputValue(), /阿嬤/);
  assert.ok(await save(page).isEnabled());
  for (const [box, bad] of [[nameBox, '  '], [nameBox, '字'.repeat(13)], [howBox, ' '], [howBox, '字'.repeat(301)]]) {
    const before = await box(page).inputValue();
    await box(page).fill(bad);
    assert.ok(await save(page).isDisabled(), `不能存：${bad.slice(0, 13)}`);
    await box(page).fill(before);
  }
  await nameBox(page).fill('巷口阿嬤');
  await form(page).getByRole('radio', { name: '水藍' }).check();
  await save(page).click();
  await gone(form(page));
  await button(page, '換老師：巷口阿嬤').waitFor();
  assert.match(await chosen(page).innerHTML(), /#bfe0e6/i, '頭像是選的顏色');
  await page.reload();
  await button(page, '換老師：巷口阿嬤').waitFor();
  await home.restart();
  await page.reload();
  await chosen(page).click();
  await list(page).locator('button[aria-pressed="true"]', { hasText: '巷口阿嬤' }).waitFor();
  assert.deepEqual((await list(page).locator('b').allInnerTexts()).slice(5), ['巷口阿嬤']);
}));

contract('設計 T26、T27 試講：先檢查老師再講，存好後選老師看得到那句；改了講法就不算數，講到一半改的不出現；只改名字顏色會留著', () => withHome({}, async (home) => {
  const checking = gate();
  home.teacher.handlers.check = async (call) => { await checking.wait(); await home.teacher.defaults.check(call); };
  const page = await home.page();
  await openNew(page);
  await fill(page, GRANNY);
  await trial(page).click();
  await form(page).getByText('檢查老師…').waitFor();
  checking.open();
  const quote = form(page).getByText('「這件事我慢慢講給你聽。」');
  await quote.waitFor();
  await save(page).click();
  await button(page, '換老師：阿嬤').waitFor();
  await chosen(page).click();
  await list(page).getByText('「這件事我慢慢講給你聽。」').waitFor();

  await button(list(page), '修改 阿嬤').click();
  await quote.waitFor();
  await nameBox(page).fill('阿公');
  await form(page).getByRole('radio', { name: '綠' }).check();
  await save(page).click();
  await gone(form(page));
  await list(page).locator('button', { hasText: '阿公' }).getByText('「這件事我慢慢講給你聽。」').waitFor();

  await button(list(page), '修改 阿公').click();
  await howBox(page).fill('講得很快。');
  await gone(quote);
  const talking = gate();
  home.teacher.handlers.voice = async (call) => { await Promise.race([talking.wait(), call.closed]); call.say('舊講法的句子'); };
  await trial(page).click();
  await until(() => home.teacher.of('voice').length === 2, '開始講');
  await howBox(page).fill('講得更快。');
  await home.teacher.of('voice')[1].closed;
  talking.open();
  await sleep(300);
  assert.equal(await form(page).getByText('舊講法的句子').count(), 0);
  assert.equal(await form(page).getByRole('alert').count(), 0, '自己改的不用說明');
  await save(page).click();
  await gone(form(page));
  assert.equal((await prefs(home)).tutors.at(-1).line, '講得更快。', '沒有示範句');
}));

contract('設計 T29 試講途中關掉表單就停掉；被另一個分頁的試講取代時說明，同一張再按一次不說明', () => withHome({}, async (home) => {
  const [a, b] = [await home.page(), await home.page()];
  for (const page of [a, b]) {
    await openNew(page);
    await fill(page, GRANNY);
  }
  home.teacher.handlers.voice = (call) => call.closed;
  const voices = (n) => until(() => home.teacher.of('voice').length === n, `第 ${n} 次試講`);
  await trial(a).click();
  await voices(1);
  await trial(b).click();
  await alert(form(a), '換成別的試講了').waitFor();
  await voices(2);
  assert.equal(await form(b).getByRole('alert').count(), 0);
  await button(form(b), '關閉').click();
  await until(() => home.teacher.running().length === 0, 'AI 停掉');
  // 同一張講到一半再按一次：停掉前一次重來，不用說明
  await trial(a).click();
  await voices(3);
  delete home.teacher.handlers.voice;
  await trial(a).click();
  await home.teacher.of('voice')[2].closed;
  await form(a).getByText('「這件事我慢慢講給你聽。」').waitFor();
  assert.equal(await form(a).getByRole('alert').count(), 0);
}));

test('設計 T30、T31 沒收到回應再按一次存只多一位；重名、滿 20 位說明原因，打的字都還在；那位刪掉後先說明，再按一次就新增', () => withHome({}, async (home) => {
  const page = await home.page();
  const other = await home.page();
  await openNew(page);
  await fill(page, GRANNY);
  // server 收到了，但回應沒有送到
  await page.route('**/api/tutors', async (route) => { await route.fetch(); await route.abort(); });
  await save(page).click();
  await alert(form(page), '連不到白板家教').waitFor();
  assert.deepEqual(await own(home), ['阿嬤']);
  await page.unrouteAll();
  const [{ id }] = (await prefs(home)).tutors.filter((t) => t.mine);
  await home.api('DELETE', `/api/tutors/${id}`);
  await save(page).click();
  await alert(form(page), '這位老師已經刪掉了').waitFor();
  assert.deepEqual([await own(home), await nameBox(page).inputValue()], [[], '阿嬤']);
  await save(page).click();
  await button(page, '換老師：阿嬤').waitFor();
  assert.deepEqual(await own(home), ['阿嬤']);

  await openNew(other);
  await howBox(other).fill('隨便講');
  for (const name of ['文老師', '阿嬤']) {
    await nameBox(other).fill(name);
    await save(other).click();
    await alert(form(other), '這個名字用過了').waitFor();
  }
  assert.deepEqual([await nameBox(other).inputValue(), await howBox(other).inputValue()], ['阿嬤', '隨便講']);
  for (let n = 2; n <= 20; n++) await add(home, { name: `第${n}位` });
  await nameBox(other).fill('第二十一位');
  await save(other).click();
  await alert(form(other), '滿 20 位').waitFor();
  assert.equal(await nameBox(other).inputValue(), '第二十一位');
  assert.equal((await own(home)).length, 20);
}));

test('設計 T30、T32 兩個分頁：各新增一位兩位都在；甲刪掉後，乙修改或選用同一位都說已經刪掉，沒有復活，打的字還在', () => withHome({}, async (home) => {
  const [a, b] = [await home.page(), await home.page()];
  for (const [page, name] of [[a, '甲師'], [b, '乙師']]) {
    await openNew(page);
    await fill(page, { name, how: `${name}的講法` });
  }
  await Promise.all([save(a).click(), save(b).click()]);
  await button(a, '換老師：甲師').waitFor();
  await button(b, '換老師：乙師').waitFor();
  assert.deepEqual((await own(home)).sort(), ['乙師', '甲師'].sort());

  await b.reload();
  await openEdit(b, '甲師');
  await howBox(b).fill('改到一半的講法');
  const third = await home.page();
  await chosen(third).click();
  await openEdit(a, '甲師');
  await button(form(a), '刪除這位老師').click();
  await button(form(a), '刪掉').click();
  await gone(form(a));
  await save(b).click();
  await alert(form(b), '這位老師已經刪掉了').waitFor();
  assert.equal(await howBox(b).inputValue(), '改到一半的講法');
  await list(third).locator('button', { hasText: '甲師' }).first().click();
  await alert(third, '這位老師已經刪掉了').waitFor();
  assert.deepEqual(await own(home), ['乙師']);
}));

test('設計 T24、T25 刪除要先確認：「留著」什麼都不變；刪掉目前選用的就改回文老師', () => withHome({}, async (home) => {
  const { id } = await add(home);
  await home.api('PUT', '/api/preferences', { tutor: id });
  const page = await home.page();
  await button(page, '換老師：阿嬤').waitFor();
  await openEdit(page, '阿嬤');
  await button(form(page), '刪除這位老師').click();
  await form(page).getByText('要刪掉阿嬤嗎？').waitFor();
  await button(form(page), '留著').click();
  assert.equal(await button(form(page), '刪掉').count(), 0);
  assert.deepEqual(await own(home), ['阿嬤']);
  await button(form(page), '刪除這位老師').click();
  await button(form(page), '刪掉').click();
  await gone(form(page));
  assert.equal(await button(list(page), '修改 阿嬤').count(), 0);
  await page.keyboard.press('Escape');
  await button(page, '換老師：文老師').waitFor();
}));

test('設計 T32 選著的老師在別的分頁刪掉了才按開始：說明已經刪掉，主題還在，再按一次由文老師開課', () => withHome({}, async (home) => {
  const { id } = await add(home);
  await home.api('PUT', '/api/preferences', { tutor: id });
  const page = await home.page();
  await button(page, '換老師：阿嬤').waitFor();
  await page.getByLabel('想學什麼').fill('季風');
  await home.api('DELETE', `/api/tutors/${id}`);
  await button(page, '開始上課').click();
  await alert(page, '選的老師已經刪掉了').waitFor();
  await button(page, '換老師：文老師').waitFor();
  assert.equal(await page.getByLabel('想學什麼').inputValue(), '季風');
  await button(page, '開始上課').click();
  await page.waitForURL(/\/lessons\//);
}));

test('設計 T33 清單檔壞掉：說明讀不出來，內建的照常能選，不能新增；直接開課記的仍是原本那位，檔案沒被改', () => withHome({}, async (home) => {
  const { id } = await add(home);
  await home.api('PUT', '/api/preferences', { tutor: id });
  const file = path.join(home.h.home, 'tutors.json');
  const good = fs.readFileSync(file);
  fs.writeFileSync(file, '{"tut');
  const page = await home.page();
  await button(page, '換老師：文老師').click();
  await alert(list(page), '自訂老師的清單檔讀不出來').waitFor();
  assert.equal(await list(page).locator('b').count(), 5);
  assert.ok(await button(list(page), '＋ 自訂老師').isDisabled());
  await page.keyboard.press('Escape');
  await page.getByLabel('想學什麼').fill('季風');
  await button(page, '開始上課').click();
  await page.waitForURL(/\/lessons\//);
  const lesson = decodeURIComponent(new URL(page.url()).pathname.split('/').at(-1));
  assert.equal(JSON.parse(fs.readFileSync(path.join(home.lessonDir(lesson), 'lesson.json'), 'utf8')).tutor, id);
  assert.equal(fs.readFileSync(file, 'utf8'), '{"tut');

  await page.goto(home.base);
  await button(page, '換老師：文老師').click();
  await list(page).locator('button', { hasText: '偵探' }).click();
  await button(page, '換老師：偵探').waitFor();
  fs.writeFileSync(file, good);
  assert.equal((await prefs(home)).tutor, 'detective', '自己換的照新的');
}));

contract('設計 T32、T33 上課頁：選到剛被刪掉的老師會說明、維持原本那位；清單檔壞掉時選單說明讀不出來、不能新增，救回來就恢復原本那位', () => withHome({}, async (home) => {
  const { id } = await add(home);
  const other = await add(home, { name: '學長' });
  const lesson = await home.start('季風', { tutor: id });
  await home.whenStatus(lesson, 'ready');
  const page = await home.page(`/lessons/${lesson}`);
  await button(page, '繼續上課').click();
  const menu = page.locator('.wb-tutor-menu');
  const face = (name) => page.locator('.wb-tutor-name', { hasText: name }).waitFor();
  await face('阿嬤');
  await button(page, '換老師').click();
  await home.api('DELETE', `/api/tutors/${other.id}`);
  await menu.locator('.wb-tutor-option', { hasText: '學長' }).click();
  await page.getByText('這位老師已經刪掉了').waitFor();
  await face('阿嬤');
  assert.equal((await home.lesson(lesson)).tutor, id);

  const file = path.join(home.h.home, 'tutors.json');
  const good = fs.readFileSync(file);
  fs.writeFileSync(file, '{"tut');
  await page.reload();
  await button(page, '繼續上課').click();
  await face('文老師');
  await button(page, '換老師').click();
  await menu.getByText('自訂老師的清單檔讀不出來').waitFor();
  assert.ok(await button(menu, '＋ 自訂老師').isDisabled());
  assert.equal(await menu.locator('.wb-tutor-option').count(), 5);
  fs.writeFileSync(file, good);
  await page.reload();
  await button(page, '繼續上課').click();
  await face('阿嬤');
  await button(page, '換老師').click();
  assert.equal(await menu.getByText('自訂老師的清單檔讀不出來').count(), 0);
}));

contract('設計 T33 清單檔壞掉、畫面是文老師時點文老師：這堂課真的換成文老師，也記成下一堂的預設；檔案救回來還是文老師', () => withHome({}, async (home) => {
  const { id } = await add(home);
  const lesson = await home.start('季風', { tutor: id });
  await home.whenStatus(lesson, 'ready');
  await home.api('PUT', '/api/preferences', { tutor: id });
  const file = path.join(home.h.home, 'tutors.json');
  const good = fs.readFileSync(file);
  fs.writeFileSync(file, '{"tut');
  const page = await home.page(`/lessons/${lesson}`);
  await button(page, '繼續上課').click();
  const face = page.locator('.wb-tutor-name', { hasText: '文老師' });
  await face.waitFor();
  await button(page, '換老師').click();
  await page.locator('.wb-tutor-option', { hasText: '文老師' }).click();
  await page.getByText('下一回合換文老師講').waitFor();
  assert.equal((await home.lesson(lesson)).tutor, DEFAULT_TUTOR);
  fs.writeFileSync(file, good);
  assert.equal((await home.api('GET', '/api/preferences')).json.tutor, DEFAULT_TUTOR);
  await page.reload();
  await button(page, '繼續上課').click();
  await face.waitFor();
}));

test('設計 T28 模型 API 試講失敗：說 API key 不對，不叫學習者去終端機登入', () => withModel({ agents: [] }, async (home, service) => {
  await home.api('PUT', '/api/teachers/default', { id: (await addModel(home, service)).id });
  const page = await home.page();
  await openNew(page);
  await fill(page, GRANNY);
  await trial(page).click();
  await form(page).getByText('「看不到」').waitFor(); // 檢查通過，假服務的回答
  service.refuse = { status: 401, body: 'bad key' };
  await trial(page).click();
  await alert(form(page), 'API key 不對').waitFor();
}));

test('設計 T64 寫不進檔案：說沒存成，打的字還在；存好了卻沒選成時另外說明', { skip: process.getuid?.() === 0 && '管理者寫得進任何資料夾' }, () => withHome({}, async (home) => {
  const page = await home.page();
  await openNew(page);
  await fill(page, GRANNY);
  fs.chmodSync(home.h.home, 0o500);
  try {
    await save(page).click();
    await alert(form(page), '沒存成，原本的清單沒有變').waitFor();
  } finally {
    fs.chmodSync(home.h.home, 0o700);
  }
  assert.deepEqual([await nameBox(page).inputValue(), await howBox(page).inputValue(), await own(home)], [GRANNY.name, GRANNY.how, []]);
  await page.route('**/api/preferences', (route) => (route.request().method() === 'PUT' ? route.abort() : route.continue()));
  await save(page).click();
  await gone(form(page));
  await alert(page, '老師存好了，但沒有換成這位').waitFor();
  assert.deepEqual([await own(home), (await prefs(home)).tutor], [['阿嬤'], 'steady']);
  await button(page, '換老師：文老師').waitFor();
}));

test('設計 T36 填到一半關掉再打開內容還在，新增與每一位的修改互不混在一起，上課頁也共用；重新整理後清空', () => withHome({}, async (home) => {
  await add(home);
  await add(home, { name: '學長', how: '直接講重點' });
  const lesson = await home.start('季風');
  await home.whenStatus(lesson, 'ready');
  const page = await home.page();
  await openNew(page);
  await fill(page, { name: '新的', how: '新的講法' });
  await page.keyboard.press('Escape');
  await button(list(page), '修改 阿嬤').click();
  assert.equal(await howBox(page).inputValue(), GRANNY.how);
  await howBox(page).fill('阿嬤改到一半');
  await button(form(page), '關閉').click();
  await button(list(page), '修改 學長').click();
  assert.equal(await howBox(page).inputValue(), '直接講重點');
  await button(form(page), '關閉').click();
  await button(list(page), '修改 阿嬤').click();
  assert.equal(await howBox(page).inputValue(), '阿嬤改到一半');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await gone(list(page));

  await page.getByRole('link', { name: '接著上 季風' }).click();
  await button(page, '繼續上課').click();
  await button(page, '換老師').click();
  await button(page, '＋ 自訂老師').click();
  assert.deepEqual([await nameBox(page).inputValue(), await howBox(page).inputValue()], ['新的', '新的講法']);
  await page.reload();
  await button(page, '繼續上課').click();
  await button(page, '換老師').click();
  await button(page, '＋ 自訂老師').click();
  assert.deepEqual([await nameBox(page).inputValue(), await howBox(page).inputValue()], ['', '']);
}));

contract('設計 T21、T23、T24、T35 用自訂老師上課：備課畫面是這位；左下角選單能新增、修改、刪除；新增的下一回合就換，修改別位不換人，刪掉改由文老師講', () => {
  const planning = gate();
  let turns = 0;
  return withHome({ teacher: {
    async plan(call) { await planning.wait(); call.say(VALID_BLUEPRINT); },
    turn(call) { turns += 1; call.commands([say('好'), write(`t${turns}`, `<p>第 ${turns} 塊</p>`, 'board', '白板'), choices()]); },
  } }, async (home) => {
    const first = await add(home, { color: '#bfe0e6' });
    await home.api('PUT', '/api/preferences', { tutor: first.id });
    const lesson = await home.start('季風');
    const page = await home.page(`/lessons/${lesson}`);
    await page.getByRole('heading', { name: '阿嬤正在備課' }).waitFor();
    assert.match(await page.locator('main').innerHTML(), /#bfe0e6/i);
    planning.open();
    await page.locator('.wb-choice').first().waitFor();
    const face = (name) => page.locator('.wb-tutor-name', { hasText: name }).waitFor();
    const menu = page.locator('.wb-tutor-menu');
    const next = async (n) => {
      await page.locator('.wb-choice').first().click();
      await page.locator(`[data-id="t${n}"]`).waitFor();
      await page.locator('.wb-choice').first().waitFor();
      return home.teacher.of('turn').at(-1).prompt;
    };
    await face('阿嬤');
    await button(page, '換老師').click();
    await button(menu, '修改 阿嬤').click();
    await howBox(page).fill('像球評一樣激動');
    await save(page).click();
    await gone(form(page));
    assert.match(await next(2), /像球評一樣激動/);

    await button(page, '換老師').click();
    await button(menu, '＋ 自訂老師').click();
    await fill(page, { name: '學長', how: '直接講重點' });
    await save(page).click();
    await gone(form(page));
    await page.getByText('下一回合換學長講').waitFor();
    await face('學長');
    assert.match(await next(3), /直接講重點/);
    const now = async () => [(await home.lesson(lesson)).tutor, (await prefs(home)).tutor];
    const { id } = (await prefs(home)).tutors.at(-1);
    assert.deepEqual(await now(), [id, id]);

    await button(page, '換老師').click();
    await button(menu, '修改 阿嬤').click();
    await nameBox(page).fill('阿公');
    await save(page).click();
    await gone(form(page));
    assert.deepEqual(await now(), [id, id], '修改沒在用的不換人');
    await face('學長');

    await button(page, '換老師').click();
    await button(menu, '修改 學長').click();
    await button(form(page), '刪除這位老師').click();
    await button(form(page), '刪掉').click();
    await gone(form(page));
    await face('文老師');
    assert.doesNotMatch(await next(4), /直接講重點/);
    await page.reload();
    await button(page, '繼續上課').click();
    await face('文老師');
  });
});
