// 附教材、上課中匯入的畫面：T14–T17、T19、T97、T104。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after } from 'node:test';
import { createCanvas } from '@napi-rs/canvas';
import { addModel, asked, attach, closeBrowser, contract, fakeModel, gate, pickModel, sees, until, withHome, withModel } from './home-helpers.mjs';
import { sleep } from './helpers.mjs';

after(closeBrowser);

const file = (name, content = '內容') => ({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(content) });
const picture = (name) => file(name, createCanvas(20, 20).toBuffer('image/png'));
/** 按附檔案，選這幾個。 */
const choose = async (page, ...files) => {
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: '附檔案' }).click();
  await (await chooser).setFiles(files);
};
const chip = (page, name) => page.getByRole('button', { name: `移除 ${name}` });
const attached = async (page, name) => {
  await chip(page, name).waitFor();
  await until(async () => !/檢查|確認/.test(await chip(page, name).innerText()), `${name} 檢查完`);
};
const topic = (page) => page.getByRole('textbox', { name: '想學什麼' });
const start = (page) => page.getByRole('button', { name: '開始上課' });
const alert = (page, text) => page.getByRole('alert').filter({ hasText: text });
const kept = (home) => (fs.existsSync(path.join(home.h.home, 'materials')) ? fs.readdirSync(path.join(home.h.home, 'materials')) : []);
const useDefault = (home, id) => home.api('PUT', '/api/teachers/default', { id });
const importFile = async (page, f) => {
  await page.locator('.wb-attach-btn').click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: '上傳檔案' }).click();
  await (await chooser).setFiles([f]);
};

contract('T11 附檔案與網址、沒打主題就能開課；移除的不會交給老師', () => withHome({}, async (home) => {
  const page = await home.page('/');
  assert.ok(await start(page).isDisabled());
  await choose(page, file('光學.txt', '光走直線'), file('不要.txt', '不要這份'));
  await attached(page, '光學.txt');
  await attached(page, '不要.txt');
  await chip(page, '不要.txt').click();
  await chip(page, '不要.txt').waitFor({ state: 'detached' });
  assert.equal(kept(home).length, 1);
  await page.getByRole('button', { name: '附網址' }).click();
  const dialog = page.getByRole('dialog', { name: '附網址' });
  await dialog.getByLabel('網址').fill('example.com');
  await dialog.getByRole('button', { name: '附上' }).click();
  await dialog.getByRole('alert').waitFor();
  await dialog.getByLabel('網址').fill('https://example.com/light');
  await dialog.getByRole('button', { name: '附上' }).click();
  await attached(page, 'https://example.com/light');
  await start(page).click();
  await page.waitForURL(/\/lessons\//);
  await until(() => home.teacher.of('plan').length, '備課');
  const { prompt } = home.teacher.of('plan')[0];
  assert.match(prompt, /課名：光學\.txt/);
  assert.match(prompt, /光走直線[\s\S]*https:\/\/example\.com\/light/);
  assert.doesNotMatch(prompt, /不要這份/);
}));

contract('T15 收不下的檔案：各自說明原因，其他教材還在、照樣能開課', () => withHome({}, async (home) => {
  const page = await home.page('/');
  await choose(page, file('好的.txt'), file('報告.docx'), file('壞.png', '不是圖片'), file('大.txt', Buffer.alloc(20 * 1024 * 1024 + 1, 'a')));
  await attached(page, '好的.txt');
  await alert(page, '「報告.docx」沒有附上：只接受 PDF').waitFor();
  await alert(page, '「壞.png」沒有附上：檔案壞掉').waitFor();
  await alert(page, '「大.txt」沒有附上：檔案太大').waitFor();
  assert.equal(await page.getByRole('button', { name: /^移除 / }).count(), 1);
  await page.getByRole('button', { name: '收起 報告.docx 的說明' }).click();
  await alert(page, '報告.docx').waitFor({ state: 'detached' });
  assert.ok(await start(page).isEnabled());
}));

contract('T13 第一次附圖片：旁邊說正在確認老師看不看得懂圖，測完才能開課；T14 看不懂的說明原因', () => {
  const hold = gate();
  return withHome({}, async (home) => {
    sees(home, ['claude']);
    const reply = home.teacher.handlers.check;
    home.teacher.handlers.check = async (call) => { await hold.wait(); await reply(call); };
    const page = await home.page('/');
    await page.getByLabel('想學什麼').fill('這一題');
    await choose(page, picture('題目.png'));
    await chip(page, '題目.png').filter({ hasText: '正在確認老師看不看得懂圖' }).waitFor();
    assert.ok(await start(page).isDisabled());
    hold.open();
    await attached(page, '題目.png');
    assert.ok(await start(page).isEnabled());
  });
});

contract('T14 附好之後換成讀不到的老師：按開始時說明是哪幾份，教材都還在，移除就能開課', () => withModel({}, async (home, service) => {
  sees(home, ['claude']);
  const mine = await addModel(home, service);
  const page = await home.page('/');
  await page.getByLabel('想學什麼').fill('這一題');
  await choose(page, picture('題目.png'), file('講義.txt'));
  await attached(page, '題目.png');
  await attached(page, '講義.txt');
  await useDefault(home, mine.id);
  await start(page).click();
  await alert(page, '現在的老師讀不到這些教材').filter({ hasText: '「題目.png」這位老師看不懂圖' }).waitFor();
  await choose(page, picture('另一張.png'));
  await alert(page, '「另一張.png」沒有附上：這位老師看不懂圖').waitFor();
  await chip(page, '題目.png').click();
  await alert(page, '現在的老師讀不到這些教材').waitFor({ state: 'detached' });
  await start(page).click();
  await page.waitForURL(/\/lessons\//);
}));

contract('T14c 讀不到時換成讀得到的 AI：原因收起來，同一份教材就能開課', () => withModel({}, async (home, service) => {
  sees(home, ['claude']);
  await addModel(home, service);
  const page = await home.page('/');
  await choose(page, picture('題目.png'));
  await attached(page, '題目.png');
  await pickModel(page, '本機模型', 'local');
  await page.keyboard.press('Escape');
  await start(page).click();
  await alert(page, '現在的老師讀不到這些教材').waitFor();
  await pickModel(page, 'Claude Code', 'Big');
  await page.keyboard.press('Escape');
  await alert(page, '現在的老師讀不到這些教材').waitFor({ state: 'detached' });
  await start(page).click();
  await page.waitForURL(/\/lessons\//);
}));

contract('剛換成讀不到的 AI、還沒存好就按開始：存好之後照樣說明讀不到', () => withModel({}, async (home, service) => {
  sees(home, ['claude']);
  await addModel(home, service);
  const page = await home.page('/');
  await choose(page, picture('題目.png'));
  await attached(page, '題目.png');
  await page.route('**/api/teachers/default', async (route) => { await sleep(600); await route.continue(); });
  await pickModel(page, '本機模型', 'local');
  await page.keyboard.press('Escape');
  await start(page).click();
  await alert(page, '現在的老師讀不到這些教材').waitFor({ timeout: 8000 });
}));

contract('T16 合計超過上限：說明是加到哪一份超過，不能開課；移除之後可以', () => withHome({}, async (home) => {
  const page = await home.page('/');
  await choose(page, file('上.txt', '字'.repeat(80_000)), file('下.txt', '字'.repeat(70_001)));
  await alert(page, '加上「下.txt」後合計 150001 字').waitFor();
  assert.ok(await start(page).isDisabled());
  await chip(page, '上.txt').click();
  await alert(page, '合計').waitFor({ state: 'detached' });
  assert.ok(await start(page).isEnabled());
}));

contract('T19 沒有老師來源時按開始：附上的教材還在；設定好老師就用它們開課', async () => {
  const service = await fakeModel();
  try {
    await withHome({ agents: [] }, async (home) => {
      const page = await home.page('/');
      await page.getByLabel('想學什麼').fill('光');
      await choose(page, file('講義.txt', '光走直線'));
      await attached(page, '講義.txt');
      await start(page).click();
      const dialog = page.getByRole('dialog', { name: '老師用什麼跑？', exact: true });
      await dialog.waitFor();
      await dialog.getByRole('button', { name: '模型 API' }).click();
      await dialog.getByLabel('哪一家').selectOption('compatible');
      await dialog.getByLabel('網址').fill(service.url);
      await dialog.getByLabel('模型').fill('local');
      await dialog.getByRole('button', { name: '用這個' }).click();
      await dialog.waitFor({ state: 'detached' });
      await chip(page, '講義.txt').waitFor();
      await start(page).click();
      await page.waitForURL(/\/lessons\//);
      await until(() => service.requests.some((r) => r.includes('光走直線')), '老師收到教材');
    });
  } finally {
    await service.close();
  }
});

contract('T97 教材過期後才按開始：說明是哪一份，主題與其他教材還在，再按一次就開課', () => withHome({ times: 'material=4000' }, async (home) => {
  const page = await home.page('/');
  await page.getByLabel('想學什麼').fill('光');
  await choose(page, file('舊的.txt'));
  await attached(page, '舊的.txt');
  await until(() => !kept(home).length, '過期刪除');
  await choose(page, file('新的.txt'));
  await attached(page, '新的.txt');
  await start(page).click();
  await alert(page, '「舊的.txt」沒有附上：放太久已經刪除了').waitFor();
  assert.equal(await page.getByLabel('想學什麼').inputValue(), '光');
  await chip(page, '新的.txt').waitFor();
  await start(page).click();
  await page.waitForURL(/\/lessons\//);
}));

contract('T97c 開新課會清掉附上的教材', () => withHome({}, async (home) => {
  await home.start('以前的課');
  const page = await home.page('/');
  await choose(page, file('講義.txt'));
  await attached(page, '講義.txt');
  await page.getByRole('button', { name: '開新課' }).click();
  await chip(page, '講義.txt').waitFor({ state: 'detached' });
  await until(() => !kept(home).length, '檔案刪除');
}));

contract('T97d 還在確認老師看不看得懂圖時就移除：檔案立刻刪除，下一份不用等它', () => {
  const hold = gate();
  return withHome({}, async (home) => {
    sees(home, ['claude']);
    const reply = home.teacher.handlers.check;
    home.teacher.handlers.check = async (call) => { await hold.wait(); await reply(call); };
    const page = await home.page('/');
    await choose(page, picture('慢的.png'));
    await chip(page, '慢的.png').filter({ hasText: '正在確認' }).waitFor();
    assert.equal(kept(home).length, 1);
    await chip(page, '慢的.png').click();
    await until(() => !kept(home).length, '測完之前就刪除');
    await choose(page, file('文字.txt'));
    await attached(page, '文字.txt');
    assert.ok(await start(page).isEnabled());
    assert.equal(await page.getByRole('alert').count(), 0);
    hold.open();
  });
});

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
