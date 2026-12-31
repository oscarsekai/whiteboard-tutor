// 打包好的網頁檔裡有什麼、沒有什麼：T23，以及隔離框的程式單獨打包、中文不轉跳脫碼。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { builtPages } from '../../server/page/build.ts';
import { sourceVersion } from '../../server/page/source.ts';
import { tempDir } from '../helpers.mjs';

const { home, board } = await builtPages({ version: await sourceVersion(), dataRoot: tempDir() });
/** 每個程式檔的內容；名稱是相對位置。 */
const scripts = [home, board].flatMap((dir) => fs.readdirSync(dir, { recursive: true }).filter((f) => f.endsWith('.js'))
  .map((f) => [path.join(path.basename(dir), f), fs.readFileSync(path.join(dir, f), 'utf8')]));

test('T23 三個網頁的程式裡沒有 Zod，也沒有 AI 的 SDK', () => {
  assert.deepEqual(scripts.map(([name]) => name).filter((n) => n.startsWith('board')).sort(), ['board/review.js', 'board/terminal.js']);
  assert.ok(scripts.length >= 3);
  const unwanted = /ZodError|invalid_type|AI_APICallError|anthropic-version|x-goog-api-key/;
  for (const [name, code] of scripts) assert.doesNotMatch(code, unwanted, name);
  // 找的這幾個字在套件裡真的有，不是永遠找不到
  const read = (...file) => fs.readFileSync(path.join(import.meta.dirname, '..', '..', 'node_modules', ...file), 'utf8');
  assert.match(read('zod', 'v4', 'core', 'errors.js'), /ZodError/);
  assert.match(read('@ai-sdk', 'provider', 'dist', 'index.js'), /AI_APICallError/);
});

test('中文照原樣寫在程式裡，不是跳脫碼：複習包靠掃描文字決定要帶哪些字型', () => {
  for (const [name, code] of scripts) {
    assert.match(code, /正在為你畫圖/, name);
    assert.doesNotMatch(code, /\\u(?:4e|5|6|7|8|9[0-9a])[0-9a-f]{2}/i, name);
  }
});

test('複習包只照自己的程式與課程挑字型，套件裡的符號表不算', () => {
  const letters = fs.readFileSync(path.join(board, 'review.txt'), 'utf8');
  for (const c of '正在為你畫圖') assert.ok(letters.includes(c), c);
  assert.ok(fs.readFileSync(path.join(board, 'review.js'), 'utf8').includes('ℵ'), '數學套件裡有這個字');
  assert.ok(!letters.includes('ℵ'));
});

test('白板頁與複習包不用太新的瀏覽器功能：複習包會交給別人打開', () => {
  for (const [name, code] of scripts) if (name.startsWith('board')) assert.doesNotMatch(code, /\bgroupBy\(|\.withResolvers\b/, name);
});
