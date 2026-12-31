// 老師設定檔讀不到、自己填的指令指到的檔案變了。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import { addModel } from '../fake-model.mjs';
import { closeBrowser, contract, fakeComputer, withHome, withModel } from '../home-helpers.mjs';
import { COMMAND_TEACHER } from '../fake-teacher.mjs';

after(closeBrowser);

// ---- X4 ----
contract('X4 自己填的指令：參數寫成 --file=路徑，檔案內容變了，之前的測試結果就不算', async () => {
  const pc = fakeComputer();
  const file = pc.plant('bin/teacher.sh', COMMAND_TEACHER);
  fs.chmodSync(file, 0o755);
  const conf = pc.plant('bin/conf.txt', '第一版\n');
  await withHome({ h: pc.h, agents: [] }, async (home) => {
    const { id } = (
      await home.api('POST', '/api/teachers',
        { kind: 'command', name: '我的指令', command: { file, args: [`--file=${conf}`, '--n=3'] } })).json;
    assert.equal((await home.api('POST', `/api/teachers/${id}/test`, {})).json.check.ok, true);
    const check = async () => (await home.api('GET', '/api/teachers')).json.sources.find((s) => s.id === id).check;
    assert.ok(await check());
    fs.writeFileSync(conf, '第二版\n');
    assert.equal(await check(), null);
  });
});

// ---- X7 ----
test('X7 讀不到老師設定檔時說出錯，不當成第一次使用；之後存檔也不會蓋掉原本的來源與 key', { skip: process.getuid?.() === 0 && 'root 什麼都讀得到' }, () =>
  withModel({}, async (home, service) => {
  await addModel(home, service, { api: { provider: 'compatible', baseUrl: service.url, key: 'fake-key-1234' } });
  const file = path.join(home.h.home, 'teachers.json');
  const before = fs.readFileSync(file, 'utf8');
  fs.chmodSync(file, 0o000);
  assert.equal((await home.api('GET', '/api/teachers')).status, 500);
  assert.equal(
    (await home.api('POST', '/api/teachers',
      { kind: 'api', name: '新的', model: 'm', api: { provider: 'compatible', baseUrl: service.url } })).status, 500);
  assert.equal((await home.api('PUT', '/api/teachers/default', { id: 'claude' })).status, 500);
  fs.chmodSync(file, 0o600);
  assert.equal(fs.readFileSync(file, 'utf8'), before);
  assert.ok(home.run.output().includes(file));
}));
