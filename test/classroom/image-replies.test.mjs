// 生圖服務回了看不懂的東西：T51。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fakeImageService, PNG_BASE64 } from '../fake-image.mjs';
import { choices, makeHome, newLesson, say, sendTurnInBackground, write } from '../helpers.mjs';
import { until } from '../fake-teacher.mjs';
import { startServer } from '../server-helpers.mjs';

const picture = { do: 'show', id: 'cat', board: 'ds', as: 'picture', describe: 'A cat', caption: '貓' };
const reply = (...parts) => ({ body: JSON.stringify({ candidates: [{ content: { parts } }] }) });
const NO_PICTURE = '生圖服務的回應裡沒有圖';

/** 這樣回應時，插圖最後的狀態。 */
async function drawnWith(answer) {
  const h = makeHome();
  // 開課時整個測試程式會卡住，所以每一堂都先開好，再開始等 server
  const dir = newLesson(h, '插圖');
  const service = await fakeImageService(answer);
  Object.assign(h.env, { WHITEBOARD_TUTOR_IMAGE_ENDPOINT: service.url, GEMINI_API_KEY: 'test-key' });
  const server = await startServer(h, dir);
  try {
    await sendTurnInBackground(h, dir, [write('title', '<h1>貓</h1>', 'ds', '白板'), say('看圖'), picture, choices()]);
    const file = path.join(dir, 'assets.json');
    const drawn = () => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8'))['cat-t1'] : undefined);
    return await until(() => ['ready', 'failed'].includes(drawn()?.status) && drawn(), '插圖有結果');
  } finally {
    await server.stop();
    await service.close();
  }
}

test('T51 生圖服務的回應不對：那張插圖說明原因、算沒畫成', async () => {
  const cases = [
    [{ body: '{}' }, NO_PICTURE], [{ body: '{"candidates":[]}' }, NO_PICTURE], [reply({ text: '畫不出來' }), NO_PICTURE],
    [reply({ inlineData: { mimeType: 'image/png', data: '' } }), NO_PICTURE],
    [{ status: 500, body: '{"error":{"message":"忙線中"}}' }, '生圖服務回 500：忙線中'], [{ status: 500, body: '{"other":1}' }, '生圖服務回 500'],
    [{ status: 502, body: '<html>壞了' }, '生圖服務回 502：<html>壞了'], [{ status: 500, body: 'null' }, '生圖服務回 500：null'],
    [{ status: 500, body: '{"error":{"message":5}}' }, '生圖服務回 500：5'],
  ];
  const results = await Promise.all(cases.map(([answer]) => drawnWith(answer)));
  results.forEach(({ status, reason }, i) => assert.deepEqual([status, reason], ['failed', cases[i][1]], cases[i][0].body));
});

test('T51 生圖服務的回應多了別的欄位、沒寫圖片種類：照樣畫成', async () => {
  const drawn = await drawnWith(reply({ text: '好的', later: 1 }, { inlineData: { data: PNG_BASE64 }, later: 2 }));
  assert.deepEqual([drawn.status, drawn.file, drawn.mimeType], ['ready', 'cat-t1.png', 'image/png']);
});
