// 每個來源能選哪些模型。設計 T10、T11、T14、T59。模型都是虛構的。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { claudeModels } from '../../server/teacher/sources/claude/models.ts';
import { tempDir } from '../helpers.mjs';
import { addModel } from '../fake-model.mjs';
import { COMMAND_TEACHER, until } from '../fake-teacher.mjs';
import { contract, withHome, withModel } from '../home-helpers.mjs';

const models = async (home, id) => (await home.api('GET', `/api/teachers/${id}/models`)).json.models;

const levels = (m) => m.levels.map((l) => [l.id, l.model, l.effort]);

contract('設計 T10、T11、T59 三家的模型與各自支援的強度；問的時候在檔案鎖裡、不送提示詞；十分鐘內不再問', () => withHome({ agents: ['claude', 'codex', 'agy'] }, async (home) => {
  const [claude, codex, agy] = await Promise.all(['claude', 'codex', 'agy'].map((id) => models(home, id)));
  assert.deepEqual(claude.map((m) => [m.name, m.preset]), [['Big', true], ['Small', false], ['Plain', false]], '預設就是清單裡的某一個時標在它上面');
  assert.deepEqual(levels(claude[0]), [['', 'big', ''], ['low', 'big', 'low'], ['medium', 'big', 'medium'], ['high', 'big', 'high']]);
  assert.deepEqual(levels(claude[2]), [['', 'plain', '']]);
  assert.deepEqual(codex.map((m) => m.name), ['預設模型', 'Code One']);
  assert.deepEqual(agy.map((m) => m.name), ['預設模型', 'Gem', 'Solo']);
  assert.deepEqual(levels(agy[1]), [['low', 'gem-low', ''], ['high', 'gem-high', '']]);
  const asked = home.teacher.of('models');
  assert.equal(asked.length, 3);
  for (const call of asked) {
    assert.match(call.env.HOME, /\/runs\/[^/]+\.d\/home$/, '用鎖裡專用的家目錄');
    assert.equal(call.prompt, '');
  }
  await Promise.all(['claude', 'codex', 'agy'].map((id) => models(home, id)));
  assert.equal(home.teacher.of('models').length, 3);
  await until(() => home.teacher.running().length === 0, '問完就停掉');
  assert.equal((await home.api('GET', '/api/teachers/nope/models')).status, 404);
}));

contract('設計 T14、T59 太久沒回、看不懂的回答、沒安裝：清單是 null，照常開課；下次再問', () =>
  withHome({ agents: ['claude', 'codex'], times: 'models=5000' }, async (home) => {
    home.teacher.handlers.models = (call) => (call.agent === 'claude' ? call.closed : call.print('看不懂的東西\n'));
    assert.deepEqual([await models(home, 'claude'), await models(home, 'codex'), await models(home, 'agy')], [null, null, null]);
    await until(() => home.teacher.running().length === 0, '停掉沒回答的');
    const id = await home.start('照常開課');
    await home.whenStatus(id, 'ready');
    delete home.teacher.handlers.models;
    assert.equal((await models(home, 'claude')).length, 3);
  }),
);

contract('設計 T59 模型 API 只列設定裡填好的那個', () => withModel({}, async (home, service) => {
  const { id } = await addModel(home, service);
  const list = await models(home, id);
  assert.deepEqual(list.map((m) => [m.name, m.levels[0]]), [['local', { id: '', model: 'local', effort: '' }]]);
  assert.equal(home.teacher.of('models').length, 0);
}));

contract('設計 T59 自己填的指令只列一個，不執行那個指令', () => withHome({}, async (home) => {
  const dir = tempDir();
  const ran = path.join(dir, 'ran');
  const file = path.join(dir, 'teacher.sh');
  fs.writeFileSync(file, COMMAND_TEACHER.replace('prompt=$(cat)', `echo x > '${ran}'\nprompt=$(cat)`), { mode: 0o755 });
  const { id } = (
    await home.api('POST', '/api/teachers', { kind: 'command', name: '我的老師', command: { file, args: [], folders: [dir] } })
  ).json;
  const list = await models(home, id);
  assert.deepEqual(list.map((m) => m.levels.map((l) => l.id)), [['']]);
  assert.equal(fs.existsSync(ran), false);
}));

const answer = (...models) => `${JSON.stringify({ type: 'control_response', response: { response: { models } } })}\n`;

const names = (...models) => claudeModels(answer(...models)).map((m) => m.name);

const model = (displayName, resolvedModel) => ({ value: displayName.toLowerCase(), displayName, resolvedModel });

test('Claude Code 的名稱沒有版本號時，從完整的模型編號補上；本來就有、或編號看不出版本時不動', () => {
  assert.deepEqual(
    names(
      model('Big', 'claude-big-7-3'),
      model('Small', 'claude-small-7'),
      model('Tiny', 'claude-tiny-7-1-20300101'),
      model('Mini', 'claude-mini-7-20300101'),
      model('Old 6.2', 'claude-old-6-2'),
      model('Plain', 'claude-plain'),
      { value: 'bare', displayName: 'Bare' },
      model('Alias', 'claude-big-7-3'),
    ),
    ['預設模型', 'Big 7.3', 'Small 7', 'Tiny 7.1', 'Mini 7', 'Old 6.2', 'Plain', 'Bare', 'Alias'],
  );
});
