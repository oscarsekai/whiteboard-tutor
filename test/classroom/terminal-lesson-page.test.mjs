// 終端機的課在網頁上的樣子，以及打不開的課。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import { asked, plainTurn } from '../fake-teacher.mjs';
import { closeBrowser, withHome } from '../home-helpers.mjs';
import { servers, serve, item, terminalLesson, typeIn } from './terminal-helpers.mjs';

after(closeBrowser);
after(() => servers.forEach((s) => s.child.kill('SIGKILL'))); // 測試中途失敗時也不留下

test('設計 T53 直接打開沒有格式版本的課：頁面說明格式不支援', () => withHome({}, async (home) => {
  const id = await home.start('以前的課');
  await home.whenStatus(id, 'ready');
  const file = path.join(home.lessonDir(id), 'lesson.json');
  const { format: _format, ...head } = JSON.parse(fs.readFileSync(file, 'utf8'));
  fs.writeFileSync(file, JSON.stringify(head));
  await home.restart();
  const page = await home.page(`/lessons/${id}`);
  await page.getByText('這堂課的格式不支援').waitFor({ timeout: 10_000 });
}));

test('T67d 開著的課讀不出來了：頁面說明打不開，不會停在舊的樣子', () => withHome({}, async (home) => {
  const { dir, id } = terminalLesson(home);
  const page = await home.page(`/lessons/${id}`);
  await item(page, 't1').waitFor();
  fs.writeFileSync(path.join(dir, 'events.jsonl'), '壞掉了\n');
  await page.getByText('存檔讀不出來，可能壞了。執行 npm start 的終端機裡寫了是哪一個檔。').waitFor();
}));

test('T67、T99 畫面：首頁標出正在終端機上課並連到那個白板頁；接手要確認，之後先請老師回答再接著上', () =>
  withHome({ teacher: { turn: (call) => call.commands(plainTurn(2)) } }, async (home) => {
  const { dir, id } = terminalLesson(home);
  const page = await home.page();
  const entry = page.getByRole('listitem').filter({ hasText: '終端機的課' });
  await page.getByRole('link', { name: '接著上 終端機的課' }).waitFor();
  const board = await home.page(`/lessons/${id}`); // 開著的頁面會自己換成提示
  await board.getByRole('button', { name: '繼續上課' }).waitFor();
  const server = await serve(home.h, dir);
  typeIn(home, dir, '終端機問的，還沒回答');
  await board.getByRole('heading', { name: '正在終端機上課' }).waitFor();
  assert.equal(await board.locator('.wb-root').count(), 0);
  await entry.getByText('正在終端機上課').waitFor();
  const url = `http://localhost:${server.port}/`;
  assert.equal(await entry.getByRole('link', { name: '終端機的課' }).getAttribute('href'), url);
  await entry.getByRole('link', { name: '終端機的課' }).click();
  await item(page, 't1').waitFor();
  assert.equal(page.url(), url);

  assert.equal(await board.getByRole('link', { name: '打開那邊的白板' }).getAttribute('href'), url);
  await board.getByRole('button', { name: '從網頁接手' }).click();
  const dialog = board.getByRole('dialog', { name: '從網頁接手這堂課？' });
  await dialog.getByRole('button', { name: '關閉' }).click();
  await dialog.waitFor({ state: 'detached' });
  assert.equal((await home.lesson(id)).status, 'terminal', '沒有確認就不接手');
  await board.getByRole('button', { name: '從網頁接手' }).click();
  await dialog.getByRole('button', { name: '確定接手' }).click();
  await board.getByText('老師還沒回答上次的問題').waitFor();
  await server.exited;
  assert.equal(home.teacher.of('turn').length, 0);
  await board.getByRole('button', { name: '繼續上課' }).click();
  await item(board, 't2').waitFor();
  await board.locator('.wb-choice').first().waitFor();
  assert.match(asked(home.teacher.of('turn')[0]), /終端機問的，還沒回答/);
  const again = await home.page();
  await again.getByRole('link', { name: '接著上 終端機的課' }).waitFor();
  assert.equal(await again.getByText('正在終端機上課').count(), 0);
}));

test('T58 畫面：終端機的課停在最後、沒有查證標示，按繼續上課就能回答', () => withHome({ teacher: { turn: (call) => call.commands(plainTurn(2)) } }, async (home) => {
  const { id } = terminalLesson(home);
  const page = await home.page(`/lessons/${id}`);
  await item(page, 't1').waitFor();
  await page.getByText('上次上到第 1 回合').waitFor();
  assert.equal(await page.getByText('上網查證').count(), 0);
  await page.getByRole('button', { name: '繼續上課' }).click();
  await page.locator('.wb-choice').first().click();
  await item(page, 't2').waitFor();
}));
