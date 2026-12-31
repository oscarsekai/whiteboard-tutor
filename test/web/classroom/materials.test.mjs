// 上課中匯入教材的畫面：T16b、T102、T104、U2。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after } from 'node:test';
import { addModel } from '../../fake-model.mjs';
import { asked } from '../../fake-teacher.mjs';
import { gate, until } from '../../helpers.mjs';
import { attach, closeBrowser, contract, withHome, withModel } from '../../home-helpers.mjs';
import { alert } from '../locators.mjs';
import { attached, choose, file, picture, start, useDefault } from '../materials-helpers.mjs';

after(closeBrowser);
const topic = (page) => page.getByRole('textbox', { name: '想學什麼' });
const importFile = async (page, f) => {
  await page.locator('.wb-attach-btn').click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: '上傳檔案' }).click();
  await (await chooser).setFiles([f]);
};

/** 打開一堂寫好第一回合的課，播到可以作答。 */
async function inClass(home, more) {
  const id = await home.start('光', more);
  await home.whenStatus(id, 'ready');
  const page = await home.page(`/lessons/${id}`);
  await page.getByRole('button', { name: '繼續上課' }).click();
  await page.locator('.wb-choice').first().waitFor();
  return { id, page };
}

contract('T104 上課中按「＋」匯入檔案與網址：打的字一起交，老師接著寫下一回合', () => withHome({}, async (home) => {
  const { page } = await inClass(home);
  await page.getByPlaceholder('輸入訊息').fill('先講這份');
  await importFile(page, file('補充.txt', '海市蜃樓'));
  await page.locator('[data-id="t2"]').waitFor();
  assert.match(asked(home.teacher.of('turn')[1]), /學習者匯入教材：補充\.txt，並說：先講這份/);
  await page.locator('.wb-choice').first().waitFor();
  await page.locator('.wb-attach-btn').click();
  await page.getByRole('button', { name: '貼網址' }).click();
  await page.getByPlaceholder(/貼上網址/).fill('https://example.com/new');
  await page.locator('.wb-url-send').click();
  await page.locator('[data-id="t3"]').waitFor();
  assert.equal(home.teacher.of('revise_plan').length, 1);
}));

contract('T104 匯入沒收下：說明是哪一份、為什麼，打的字與選項都還在，還能繼續上', () => withHome({}, async (home) => {
  const { page } = await inClass(home);
  const input = page.getByPlaceholder('輸入訊息');
  await input.fill('看這張');
  await importFile(page, picture('圖.png'));
  await alert(page, '「圖.png」沒有匯入：這位老師看不懂圖').waitFor();
  assert.equal(await input.inputValue(), '看這張');
  await page.locator('.wb-choice').first().click();
  await page.locator('[data-id="t2"]').waitFor();
  await alert(page, '沒有匯入').waitFor({ state: 'detached' });
}));

contract('U2 用 Antigravity 時附網址、上課中貼網址：不收下，說明打不開網頁與怎麼辦；其他教材與打的字都還在', () => withHome({ agents: ['agy'] }, async (home) => {
  const why = '這位老師打不開網頁，可以改附檔案或換老師';
  const page = await home.page('/');
  await topic(page).fill('光的折射');
  await choose(page, file('光學.txt', '光走直線'));
  await attached(page, '光學.txt');
  await page.getByRole('button', { name: '附網址' }).click();
  const dialog = page.getByRole('dialog', { name: '附網址' });
  await dialog.getByLabel('網址').fill('https://example.com/light');
  await dialog.getByRole('button', { name: '附上' }).click();
  await page.getByText(why).waitFor();
  assert.equal(await topic(page).inputValue(), '光的折射');
  await attached(page, '光學.txt');

  const { page: board } = await inClass(home);
  const input = board.getByPlaceholder('輸入訊息');
  await input.fill('看這一頁');
  await board.locator('.wb-attach-btn').click();
  await board.getByRole('button', { name: '貼網址' }).click();
  await board.getByPlaceholder(/貼上網址/).fill('https://example.com/new');
  await board.locator('.wb-url-send').click();
  await alert(board, `「https://example.com/new」沒有匯入：${why}`).waitFor();
  assert.equal(await input.inputValue(), '看這一頁');
}));

contract('T104 等檢查時又打了新的字：沒收下時，原本的字放回來，新的也還在', () => withHome({}, async (home) => {
  const { page } = await inClass(home);
  const hold = gate();
  await page.route('**/api/materials', async (route) => { await hold.wait(); await route.continue(); });
  const input = page.getByPlaceholder('輸入訊息');
  await input.fill('舊的話');
  await importFile(page, file('壞.pdf', 'x'));
  await page.getByText('正在檢查教材').waitFor();
  await input.fill('新的問題');
  hold.open();
  await alert(page, '「壞.pdf」沒有匯入').waitFor();
  assert.equal(await input.inputValue(), '舊的話 新的問題');
}));

contract('T102 問的話加上教材超過老師能收的長度：說明原因，打的字還在，寫短一點就能繼續', () => withModel({}, async (home, service) => {
  await useDefault(home, (await addModel(home, service, { maxChars: 30_000 })).id);
  const { page } = await inClass(home, { materialIds: [attach(home, { kind: 'text', name: '講義.txt', text: '字'.repeat(3000) })] });
  const input = page.getByPlaceholder('輸入訊息');
  await input.fill('問'.repeat(6000));
  await input.press('Enter');
  await page.getByText('這段話加上教材，超過這位老師能收的長度').waitFor();
  assert.equal((await input.inputValue()).length, 6000);
  await input.fill('短一點的問題');
  const before = service.requests.length;
  await input.press('Enter');
  await until(() => service.requests.slice(before).some((r) => r.includes('短一點的問題')), '老師收到');
}));

contract('T16b 接續的課教材超過上限：列出來讓學習者移除，移除後可以繼續', () => withHome({}, async (home) => {
  const materialIds = ['上.txt', '下.txt'].map((name) => attach(home, { kind: 'text', name, text: '字'.repeat(60_000) }));
  const id = await home.start('光', { materialIds });
  await home.whenStatus(id, 'ready');
  const saved = path.join(home.lessonDir(id), 'home.json');
  const data = JSON.parse(fs.readFileSync(saved, 'utf8'));
  for (const m of data.materials) m.chars = 90_000;
  fs.writeFileSync(saved, JSON.stringify(data));
  const page = await home.page(`/lessons/${id}`);
  await page.getByRole('button', { name: '繼續上課' }).click();
  await alert(page, '教材太多，老師收不下').waitFor();
  await page.locator('.wb-choice').first().click();
  await page.getByText('教材超過上限，請先移除幾份').waitFor();
  await page.getByRole('button', { name: '移除 上.txt' }).click();
  await alert(page, '教材太多').waitFor({ state: 'detached' });
  await page.locator('.wb-choice').first().click();
  await page.locator('[data-id="t2"]').waitFor();
}));
