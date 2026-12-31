// 測試自己開的暫存資料夾：程序結束時刪掉，失敗、被停掉也一樣；別人的不動。
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { skillDir, tempDir } from '../helpers.mjs';

const program = (rest) => [
  '--input-type=module',
  '-e',
  `import fs from 'node:fs'; import { tempDir, makeHome } from ${JSON.stringify(path.join(skillDir, 'test', 'helpers.mjs'))};
const dirs = [tempDir(), makeHome().home, tempDir('wb-other-', '/tmp')];
fs.mkdirSync(dirs[0] + '/deep/er', { recursive: true });
fs.writeFileSync(dirs[0] + '/deep/er/file', 'x');
fs.chmodSync(dirs[0] + '/deep/er', 0o500);
console.log(JSON.stringify(dirs));
${rest}`];
const left = (stdout) => {
  const dirs = JSON.parse(stdout);
  assert.equal(dirs.length, 3);
  return dirs.filter((d) => fs.existsSync(d));
};

test('暫存資料夾在程序結束時刪掉，丟錯或 process.exit 也一樣；別的程序開的不動', () => {
  const other = tempDir();
  for (const [rest, status] of [['', 0], ['throw new Error("壞掉")', 1], ['process.exit(3)', 3]]) {
    const r = spawnSync(process.execPath, program(rest), { encoding: 'utf8' });
    assert.equal(r.status, status, r.stderr);
    assert.deepEqual(left(r.stdout), []);
  }
  assert.ok(fs.existsSync(other));
});

test('測試被中途停掉時也刪掉', async () => {
  for (const signal of ['SIGINT', 'SIGTERM']) {
    const child = spawn(process.execPath, program('setInterval(() => {}, 1000)'), { stdio: ['ignore', 'pipe', 'inherit'] });
    const stdout = await new Promise((r) => child.stdout.once('data', (d) => r(String(d))));
    const closed = new Promise((r) => child.once('close', r));
    child.kill(signal);
    await closed;
    assert.deepEqual(left(stdout), [], signal);
  }
});
