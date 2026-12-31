// 網頁開的課的插圖：T92。生圖服務是假的。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import { choices, commands, say, until, write } from '../helpers.mjs';
import { asked } from '../fake-teacher.mjs';
import { closeBrowser, withHome } from '../home-helpers.mjs';
import { fakeImageService, PNG_BASE64 } from '../fake-image.mjs';

after(closeBrowser);

const KEY = 'test-key-AQ.fake-picture';
const picture = { do: 'show', id: 'pic', as: 'picture', describe: 'A sketch of 季風', caption: '風從海上來', board: 'board' };
const diagram = { ...picture, as: 'sketch', describe: undefined,
  svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300">'
    + '<rect x="20" y="20" width="300" height="200" fill="none" stroke="#2563a8"/></svg>' };
const withPicture = () => {
  let n = 0;
  return (call) => call.commands([say('看圖'), write(`t${++n}`, `<p>第 ${n} 塊</p>`, 'board', '白板'), ...(n === 1 ? [picture] : []), choices()]);
};
const button = (page, name) => page.getByRole('button', { name });
const seen = (page) => page.locator('[data-id="pic"]');

async function withPictures(service, options, fn) {
  const fake = await fakeImageService(service);
  try {
    await withHome({ ...options, env: { WHITEBOARD_TUTOR_IMAGE_ENDPOINT: fake.url, ...options.env } }, (home) => fn(home, fake));
  } finally {
    await fake.close();
  }
}

test('T92 有 key：server 生圖並補上，重新打開與複習包都有；老師碰不到 key', () =>
  withPictures({ delay: 4000 }, { env: { GEMINI_API_KEY: KEY }, teacher: { turn: withPicture() } }, async (home, fake) => {
  const page = await home.page(); // 先開好瀏覽器，才來得及看到「正在畫」
  const id = await home.start('季風');
  await page.goto(`${home.base}lessons/${encodeURIComponent(id)}?cps=1000&wcps=1000`);
  await seen(page).getByText('正在為你畫圖…').waitFor();
  await until(() => seen(page).locator('img').evaluate((img) => img.naturalWidth > 0), '圖補上了');
  assert.equal(fake.requests.length, 1);
  assert.equal(fake.requests[0].headers['x-goog-api-key'], KEY);
  assert.match(home.teacher.of('turn')[0].prompt, /這堂課有 key，可以用 as:"picture"/);
  assert.ok(!JSON.stringify(home.teacher.calls).includes(KEY), '老師收到的內容與環境變數都沒有 key');

  await page.reload();
  await until(() => seen(page).locator('img').evaluate((img) => img.naturalWidth > 0), '重新打開還在');
  await home.whenStatus(id, 'ready');
  await home.api('POST', `/api/lessons/${id}/events`, { kind: 'end' });
  await home.whenStatus(id, 'done');
  assert.ok((await home.api('GET', `/api/lessons/${id}/review`)).text.includes(PNG_BASE64), '複習包內嵌圖');
  assert.equal(fake.requests.length, 1, '同一張只畫一次');
}));

test('T92 沒有 key：老師收到改畫 SVG 的規則；還是用了插圖時請它重寫成 SVG，不呼叫生圖服務', () =>
  withPictures({}, { teacher: { turn: withPicture(), fix: (call) => call.commands([diagram]) } }, async (home, fake) => {
  const id = await home.start('季風');
  await home.whenStatus(id, 'ready');
  assert.match(home.teacher.of('turn')[0].prompt, /這堂課沒有 key，不能用 as:"picture"，場景改用 as:"sketch" 畫 SVG/);
  assert.match(asked(home.teacher.of('fix')[0]), /沒有生圖 key，不能用 picture/);
  assert.equal(commands(home.lessonDir(id)).find((c) => c.id === 'pic').as, 'sketch');
  const page = await home.page(`/lessons/${id}`);
  await button(page, '繼續上課').click();
  await seen(page).locator('svg').first().waitFor();
  assert.equal(fake.requests.length, 0);
}));

test('T92 生圖失敗：顯示插圖沒畫成，課照上', () =>
  withPictures({ status: 500 }, { env: { GEMINI_API_KEY: KEY }, teacher: { turn: withPicture() } }, async (home) => {
  const id = await home.start('季風');
  const page = await home.page(`/lessons/${id}`);
  await seen(page).getByText('插圖沒畫成').waitFor();
  await page.locator('.wb-choice').first().click();
  await page.locator('[data-id="t2"]').waitFor();
  assert.equal((await home.whenStatus(id, 'ready')).error, null);
  assert.ok(!fs.readFileSync(path.join(home.lessonDir(id), 'assets.json'), 'utf8').includes(KEY));
}));

test('T92 圖還沒畫好就關掉首頁：重開後直接下載複習包，圖也補得上', () =>
  withPictures({ delay: 60_000 }, { env: { GEMINI_API_KEY: KEY }, teacher: { turn: withPicture() } }, async (home, fake) => {
  const id = await home.start('季風');
  await home.whenStatus(id, 'ready');
  await home.api('POST', `/api/lessons/${id}/events`, { kind: 'end' });
  await home.whenStatus(id, 'done');
  await until(() => fake.requests.length === 1, '開始畫');
  await home.restart('SIGKILL');
  fake.set({ delay: 0 });
  assert.ok((await home.api('GET', `/api/lessons/${id}/review`)).text.includes(PNG_BASE64));
}));
