// 自訂老師的清單檔壞掉：設計 T33。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import { DEFAULT_TUTOR } from '../../../shared/rules.ts';
import { closeBrowser, contract, withHome } from '../../home-helpers.mjs';
import { add, fill, list, prefs } from './tutor-helpers.mjs';
import { alert, button } from '../locators.mjs';

after(closeBrowser);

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
