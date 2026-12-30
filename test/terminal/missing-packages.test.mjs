// 還沒執行 npm install 就用終端機的課堂工具：T52。
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { freshCopy, makeHome, newLesson } from '../helpers.mjs';

const MISSING = '找不到需要的套件，請先在這個資料夾執行 npm install。\n';
/** 資料夾裡每個檔的內容。 */
const snapshot = (root) => fs.readdirSync(root, { recursive: true }).sort()
  .map((f) => [f, fs.statSync(path.join(root, f)).isFile() ? fs.readFileSync(path.join(root, f), 'utf8') : null]);

test('T52 沒裝套件：每個子命令都說要先執行 npm install，結束碼 1，stdout 是空的，課程資料夾沒有被改', () => {
  const h = makeHome();
  const dir = newLesson(h);
  const before = snapshot(h.home);
  const program = path.join(freshCopy({ installed: false }), 'bin', 'whiteboard.mjs');
  const calls = [
    ['new', '--title', '新的課'], ['plan', dir, '-'], ['turn', dir, '-'], ['wait', dir, '--timeout', '1'], ['say', dir, '你好'],
    ['tutor', dir, 'fixer'], ['end', dir], ['export', dir], ['serve', dir], ['stop', dir], [], ['不認得的'],
  ];
  for (const args of calls) {
    const { status, stdout, stderr } = spawnSync(process.execPath, [program, ...args], { encoding: 'utf8', env: h.env, input: '' });
    assert.deepEqual({ status, stdout, stderr }, { status: 1, stdout: '', stderr: MISSING }, args.join(' '));
  }
  assert.deepEqual(snapshot(h.home), before);
});
