// 換模型與強度：沒通過的不收、一次存好、只改這一堂。設計 T13、T60、T69。
import assert from 'node:assert/strict';
import { contract, withHome } from '../home-helpers.mjs';
import { until } from '../fake-teacher.mjs';

const source = async (home, id) => (await home.api('GET', '/api/teachers')).json.sources.find((s) => s.id === id);

const save = (home, id, model, effort) => home.api('PUT', `/api/teachers/${id}`, { model, effort });

contract('設計 T60 測過沒通過只擋那一格強度：預設與這堂課都換不過去；重測通過後可以', () => withHome({}, async (home) => {
  const lesson = await home.start('換模型');
  await home.whenStatus(lesson, 'ready');
  let bad = true;
  home.teacher.handlers.check = (call) =>
    bad && call.args.includes('high') && call.prompt.includes('格式測試') ? call.say('不照格式\n') : home.teacher.defaults.check(call);
  const tested = (await home.api('POST', '/api/teachers/claude/test', { input: { model: 'big', effort: 'high' } })).json;
  assert.equal(tested.check.ok, false);
  assert.equal((await source(home, 'claude')).model, '', '沒通過就不存');

  // 這堂課先換過去，下一次叫它之前檢查沒過，就會留下紀錄
  assert.equal(
    (await home.api('PATCH', `/api/lessons/${lesson}`, { teacher: { sourceId: 'claude', model: 'big', effort: 'high' } })).status,
    200,
  );
  await home.api('POST', `/api/lessons/${lesson}/events`, { kind: 'ask', type: 'chat', text: '繼續' });
  const stopped = await home.whenStatus(lesson, 'interrupted');
  assert.equal(stopped.error.code, 'check_failed');
  const { failed } = await source(home, 'claude');
  assert.deepEqual(failed.map((f) => [f.model, f.effort]), [['big', 'high']]);
  assert.deepEqual(failed[0].items, ['format'], '只說是哪幾項');

  assert.equal(
    (await home.api('PATCH', `/api/lessons/${lesson}`, { teacher: { sourceId: 'claude', model: 'big', effort: 'low' } })).status,
    200,
    '別的強度可以',
  );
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
  assert.equal(
    (await home.api('PATCH', `/api/lessons/${lesson}`, { teacher: { sourceId: 'claude', model: 'big', effort: 'high' } })).status,
    200,
  );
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
  assert.equal(
    (await home.api('PATCH', `/api/lessons/${lesson}`, { teacher: { sourceId: 'codex', model: 'code-one', effort: 'low' } })).status,
    200,
  );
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
  for (const model of ['small', 'plain', 'big'])
    assert.equal((await home.api('PATCH', `/api/lessons/${a}`, { teacher: { sourceId: 'claude', model, effort: '' } })).status, 200);
  assert.deepEqual(
    [(await home.lesson(a)).teacher.model, (await home.lesson(b)).teacher.model, (await source(home, 'claude')).model],
    ['big', '', ''],
  );
  await home.api('POST', `/api/lessons/${a}/events`, { kind: 'reopen' });
  await home.api('POST', `/api/lessons/${a}/events`, { kind: 'ask', type: 'chat', text: '再說' });
  await home.whenStatus(a, 'ready');
  const { args } = home.teacher.of('turn').at(-1);
  assert.equal(args[args.indexOf('--model') + 1], 'big');
}));
