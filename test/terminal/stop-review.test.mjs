// 停掉白板 server 時順便做複習包；做不成要讓呼叫的人知道。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { makeHome, newLesson, sendTurn } from '../helpers.mjs';
import { plainTurn } from '../home-helpers.mjs';
import { startServer } from '../server-helpers.mjs';

test('T42 停掉時複習包寫不進去：結束碼 1、說收尾時出錯，登記照樣拿掉；寫得進去之後匯出就有', async () => {
  const h = makeHome();
  const dir = newLesson(h, '季風');
  sendTurn(h, dir, plainTurn(1));
  const server = await startServer(h, dir);
  let printed = '';
  server.child.stderr.on('data', (d) => (printed += d));
  const review = path.join(dir, 'review.html');
  fs.mkdirSync(path.join(review, 'x'), { recursive: true }); // 同名的資料夾：檔案換不進去
  assert.deepEqual(await server.stop(), { code: 1, signal: null });
  assert.match(printed, /^收尾時出錯：/);
  assert.equal(fs.existsSync(path.join(dir, 'server.json')), false);
  fs.rmSync(review, { recursive: true });
  assert.equal(h.run(['export', dir]).status, 0);
  assert.ok(fs.statSync(review).isFile());
});
