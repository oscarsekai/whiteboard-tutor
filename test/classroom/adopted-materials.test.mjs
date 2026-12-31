// 從網頁接續終端機的課：在那邊匯入的教材，老師讀不到的先問學習者。
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createCanvas } from '@napi-rs/canvas';
import { events, sendTurn } from '../helpers.mjs';
import { startServer } from '../server-helpers.mjs';
import { addModel } from '../fake-model.mjs';
import { asked, plainTurn, until } from '../fake-teacher.mjs';
import { closeBrowser, withHome, withModel } from '../home-helpers.mjs';
import { post, makeDefault, terminalLesson } from './saved-lesson-helpers.mjs';

after(closeBrowser);

// ---- X3 從網頁接續終端機的課 ----
/** 在終端機的白板頁匯入一張圖和一個網址，再關掉白板 server。 */
const importThere = async (home, dir, { image = true, url = 'https://example.com/a' } = {}) => {
  const server = await startServer(home.h, dir);
  try {
    if (image) assert.equal(
      (await fetch(`${server.url}material/file?name=${encodeURIComponent('照片.png')}`,
        { method: 'POST', body: createCanvas(20, 20).toBuffer('image/png') })).status, 200);
    if (url) assert.equal((await fetch(new URL('material/url', server.url), { method: 'POST', body: JSON.stringify({ url }) })).status,
      200);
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
    assert.deepEqual([res.status, res.json.error.code, res.json.error.items.map((i) => [i.name, i.reason])],
      [409, 'confirm', [['照片.png', 'image'], ['https://example.com/a', 'url']]], event.kind);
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
  await until(() => { const e = events(dir); return e.some((x) => x.text === '同時問的') && e.some((x) => x.material?.name === 'b.txt'); },
    '兩件都送出');
  await home.whenStatus(id, 'ready');
  assert.equal((await home.lesson(id)).materials.length, 2);
}));
