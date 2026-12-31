// 模型清單與換模型：首頁 server 的 HTTP，後面是假的 AI。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after } from 'node:test';
import { addModel, closeBrowser, COMMAND_TEACHER, contract, until, withHome, withModel } from './home-helpers.mjs';
import { tempDir } from './helpers.mjs';

after(closeBrowser);

const models = async (home, id) => (await home.api('GET', `/api/teachers/${id}/models`)).json.models;
const source = async (home, id) => (await home.api('GET', '/api/teachers')).json.sources.find((s) => s.id === id);
const save = (home, id, model, effort) => home.api('PUT', `/api/teachers/${id}`, { model, effort });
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

contract('設計 T14、T59 太久沒回、看不懂的回答、沒安裝：清單是 null，照常開課；下次再問', () => withHome({ agents: ['claude', 'codex'], times: 'models=5000' }, async (home) => {
  home.teacher.handlers.models = (call) => (call.agent === 'claude' ? call.closed : call.print('看不懂的東西\n'));
  assert.deepEqual([await models(home, 'claude'), await models(home, 'codex'), await models(home, 'agy')], [null, null, null]);
  await until(() => home.teacher.running().length === 0, '停掉沒回答的');
  const id = await home.start('照常開課');
  await home.whenStatus(id, 'ready');
  delete home.teacher.handlers.models;
  assert.equal((await models(home, 'claude')).length, 3);
}));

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
  const { id } = (await home.api('POST', '/api/teachers', { kind: 'command', name: '我的老師', command: { file, args: [], folders: [dir] } })).json;
  const list = await models(home, id);
  assert.deepEqual(list.map((m) => m.levels.map((l) => l.id)), [['']]);
  assert.equal(fs.existsSync(ran), false);
}));

contract('設計 T60 測過沒通過只擋那一格強度：預設與這堂課都換不過去；重測通過後可以', () => withHome({}, async (home) => {
  const lesson = await home.start('換模型');
  await home.whenStatus(lesson, 'ready');
  let bad = true;
  home.teacher.handlers.check = (call) => (bad && call.args.includes('high') && call.prompt.includes('格式測試') ? call.say('不照格式\n') : home.teacher.defaults.check(call));
  const tested = (await home.api('POST', '/api/teachers/claude/test', { input: { model: 'big', effort: 'high' } })).json;
  assert.equal(tested.check.ok, false);
  assert.equal((await source(home, 'claude')).model, '', '沒通過就不存');

  // 這堂課先換過去，下一次叫它之前檢查沒過，就會留下紀錄
  assert.equal((await home.api('PATCH', `/api/lessons/${lesson}`, { teacher: { sourceId: 'claude', model: 'big', effort: 'high' } })).status, 200);
  await home.api('POST', `/api/lessons/${lesson}/events`, { kind: 'ask', type: 'chat', text: '繼續' });
  const stopped = await home.whenStatus(lesson, 'interrupted');
  assert.equal(stopped.error.code, 'check_failed');
  const { failed } = await source(home, 'claude');
  assert.deepEqual(failed.map((f) => [f.model, f.effort]), [['big', 'high']]);
  assert.deepEqual(failed[0].items, ['format'], '只說是哪幾項');

  assert.equal((await home.api('PATCH', `/api/lessons/${lesson}`, { teacher: { sourceId: 'claude', model: 'big', effort: 'low' } })).status, 200, '別的強度可以');
  await home.api('POST', `/api/lessons/${lesson}/events`, { kind: 'retry' });
  await home.whenStatus(lesson, 'ready');
  const refused = await home.api('PATCH', `/api/lessons/${lesson}`, { teacher: { sourceId: 'claude', model: 'big', effort: 'high' } });
  assert.deepEqual([refused.status, refused.json.error.code], [409, 'check_failed']);
  assert.equal((await home.lesson(lesson)).teacher.effort, 'low');
  const saved = await save(home, 'claude', 'big', 'high');
  assert.deepEqual([saved.status, saved.json.error.code], [409, 'check_failed']);
  assert.equal((await source(home, 'claude')).model, '');

  bad = false;
  assert.equal((await home.api('POST', '/api/teachers/claude/test', { input: { model: 'big', effort: 'high' } })).json.check.ok, true);
  assert.deepEqual((await source(home, 'claude')).failed, []);
  assert.equal((await home.api('PATCH', `/api/lessons/${lesson}`, { teacher: { sourceId: 'claude', model: 'big', effort: 'high' } })).status, 200);
}));

contract('設計 T60 換預設與它的模型是一次存好：不能用的組合、不認得的來源都不收，原本的完全不變', () => withHome({ agents: ['claude', 'codex'] }, async (home) => {
  const now = async () => {
    const { sources, defaultId } = (await home.api('GET', '/api/teachers')).json;
    return [defaultId, ...sources.filter((s) => s.id !== 'agy').map((s) => [s.model, s.effort])];
  };
  const use = async (body) => {
    const res = await home.api('PUT', '/api/teachers/default', body);
    return [res.status, res.json.error?.code];
  };
  assert.deepEqual(await use({ id: 'codex', model: 'code-one', effort: 'high' }), [200, undefined]);
  assert.deepEqual(await now(), ['codex', ['', ''], ['code-one', 'high']]);
  assert.deepEqual(await use({ id: 'claude' }), [200, undefined], '沒給模型就照它原本的');
  assert.deepEqual(await now(), ['claude', ['', ''], ['code-one', 'high']]);

  home.teacher.handlers.check = (call) => (call.prompt.includes('格式測試') ? call.say('不照格式\n') : home.teacher.defaults.check(call));
  const lesson = await home.start('換模型');
  await home.whenStatus(lesson, 'not_ready');
  assert.equal((await home.api('PATCH', `/api/lessons/${lesson}`, { teacher: { sourceId: 'codex', model: 'code-one', effort: 'low' } })).status, 200);
  await home.api('POST', `/api/lessons/${lesson}/events`, { kind: 'retry' });
  await until(async () => (await source(home, 'codex')).failed.length, '留下紀錄');
  assert.deepEqual(await use({ id: 'codex', model: 'code-one', effort: 'low' }), [409, 'check_failed']);
  assert.deepEqual(await use({ id: 'nobody', model: 'x' }), [404, 'not_found']);
  assert.deepEqual(await now(), ['claude', ['', ''], ['code-one', 'high']]);
}));

contract('設計 T13、T69 上課中換模型只改這一堂；下課後換了再繼續上就用新的', () => withHome({}, async (home) => {
  const [a, b] = [await home.start('甲'), await home.start('乙')];
  for (const id of [a, b]) await home.whenStatus(id, 'ready');
  await home.api('POST', `/api/lessons/${a}/events`, { kind: 'end' });
  await home.whenStatus(a, 'done');
  for (const model of ['small', 'plain', 'big']) assert.equal((await home.api('PATCH', `/api/lessons/${a}`, { teacher: { sourceId: 'claude', model, effort: '' } })).status, 200);
  assert.deepEqual([(await home.lesson(a)).teacher.model, (await home.lesson(b)).teacher.model, (await source(home, 'claude')).model], ['big', '', '']);
  await home.api('POST', `/api/lessons/${a}/events`, { kind: 'reopen' });
  await home.api('POST', `/api/lessons/${a}/events`, { kind: 'ask', type: 'chat', text: '再說' });
  await home.whenStatus(a, 'ready');
  const { args } = home.teacher.of('turn').at(-1);
  assert.equal(args[args.indexOf('--model') + 1], 'big');
}));
