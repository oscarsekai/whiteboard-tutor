// 上課頁選老師、用自訂老師上課：設計 T21、T23、T24、T32、T33、T35。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import { choices, gate, say, until, VALID_BLUEPRINT, write } from '../../helpers.mjs';
import { closeBrowser, contract, withHome } from '../../home-helpers.mjs';
import { add, fill, form, howBox, nameBox, prefs, save } from './tutor-helpers.mjs';
import { button, gone } from '../locators.mjs';

after(closeBrowser);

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

test('上課頁換老師沒存成：說明原因，頭像換回這堂課記的那位；中英文都是', () => withHome({}, async (home) => {
  const id = await home.start('季風');
  await home.whenStatus(id, 'ready');
  for (const [locale, resume, change, words] of [
    ['zh-TW', '繼續上課', '換老師', '連不到白板家教'], ['en-US', 'Continue class', '換老師', 'Can’t reach Whiteboard Tutor'],
  ]) {
    const page = await home.page(`/lessons/${id}`, { locale });
    await button(page, resume).click();
    await page.route(/\/api\/lessons\/[^/]+$/, (r) => (r.request().method() === 'PATCH' ? r.abort() : r.continue()));
    await button(page, change).click();
    await page.locator('.wb-tutor-option[data-tutor="detective"]').click();
    await page.locator('.wb-status', { hasText: words }).waitFor();
    assert.equal(await page.locator('.wb-tutor-btn').getAttribute('data-tutor'), 'steady');
    assert.equal((await home.lesson(id)).tutor, 'steady');
  }
}));

test('上課頁換老師存成了、回應卻沒收到：畫面留在實際存的那位，還能再換回原本那位', () => withHome({}, async (home) => {
  const id = await home.start('季風');
  await home.whenStatus(id, 'ready');
  const page = await home.page(`/lessons/${id}`);
  await button(page, '繼續上課').click();
  const shown = (tutor) => page.locator(`.wb-tutor-btn[data-tutor="${tutor}"]`).waitFor();
  const pick = async (tutor) => {
    await button(page, '換老師').click();
    await page.locator(`.wb-tutor-option[data-tutor="${tutor}"]`).click();
  };
  await page.route(/\/api\/lessons\/[^/]+$/, async (r) => {
    if (r.request().method() !== 'PATCH') return r.continue();
    await r.fetch();
    await home.api('PATCH', `/api/lessons/${id}`, { title: '改過的課名' });
    await page.waitForFunction(() => document.title.includes('改過的課名')); // 推送先到了：那次的狀態也帶著新的老師
    return r.abort();
  });
  await pick('detective');
  await page.locator('.wb-status', { hasText: '連不到白板家教' }).waitFor();
  await shown('detective');
  await page.unrouteAll();
  await pick('steady');
  await until(async () => (await home.lesson(id)).tutor === 'steady', '換回來了');
  await shown('steady');
}));

test('上課頁換老師剛存好，別的分頁又換了一位：畫面是後來那位，不會跳回自己點的', () => withHome({}, async (home) => {
  const id = await home.start('季風');
  await home.whenStatus(id, 'ready');
  const page = await home.page(`/lessons/${id}`);
  await button(page, '繼續上課').click();
  const shown = (tutor) => page.locator(`.wb-tutor-btn[data-tutor="${tutor}"]`).waitFor();
  const hold = gate();
  await page.route('**/api/preferences', async (r) => { await hold.wait(); await r.continue(); }); // 存好之後會重抓這個
  await button(page, '換老師').click();
  await page.locator('.wb-tutor-option[data-tutor="detective"]').click();
  await until(async () => (await home.lesson(id)).tutor === 'detective', '存好了');
  await home.api('PATCH', `/api/lessons/${id}`, { tutor: 'chef' });
  await shown('chef');
  hold.open();
  await page.locator('.wb-status', { hasText: '下一回合換' }).waitFor();
  await shown('chef');
}));
