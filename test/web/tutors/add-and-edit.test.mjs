// 首頁選老師與自訂老師的表單：設計 T18–T20、T22、T24、T25、T30–T32、T36、T64。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { after, test } from 'node:test';
import { closeBrowser, withHome } from '../../home-helpers.mjs';
import { add, chosen, fill, form, GRANNY, howBox, list, nameBox, openNew, prefs, save } from './tutor-helpers.mjs';
import { alert, button, gone } from '../locators.mjs';

after(closeBrowser);
const own = async (home) => (await prefs(home)).tutors.filter((t) => t.mine).map((t) => t.name);
/** 從首頁打開這一位的修改表單。 */
async function openEdit(page, name) {
  await chosen(page).click();
  await button(list(page), `修改 ${name}`).click();
  await form(page).waitFor();
}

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
