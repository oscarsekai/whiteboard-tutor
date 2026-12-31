// 上課中的教材：匯入、換了讀不到的 AI。T16b、T104、U1、U4、U5。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createCanvas } from '@napi-rs/canvas';
import { commands, events, gate, until, VALID_BLUEPRINT } from '../helpers.mjs';
import { addModel } from '../fake-model.mjs';
import { asked, COMMAND_TEACHER, plainTurn, sees } from '../fake-teacher.mjs';
import { contract, withHome, withModel } from '../home-helpers.mjs';

const base64 = (data) => Buffer.from(data).toString('base64');
const add = (home, name, data, more = {}) => home.api('POST', '/api/materials', { kind: 'file', name, data: base64(data), ...more });
const addUrl = (home, url, more = {}) => home.api('POST', '/api/materials', { kind: 'url', url, ...more });
const open = (home, materialIds, topic = '光') => home.api('POST', '/api/lessons', { topic, mode: 'topic', materialIds });
const answer = (home, id, turn = 1) => home.api('POST', `/api/lessons/${id}/events`, { kind: 'answer', turn, optionIndex: 0 });
/** 還沒開課的教材，存著哪幾份。 */
const kept = (home) => (fs.existsSync(path.join(home.h.home, 'materials')) ? fs.readdirSync(path.join(home.h.home, 'materials')) : []);
const png = (width = 40, height = 40) => {
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#b4472a';
  ctx.fillRect(0, 0, width, height);
  return canvas.toBuffer('image/png');
};
const added = (res) => {
  assert.equal(res.status, 201, res.text);
  return res.json;
};

/** 上到第一回合寫完的課。 */
async function ready(home, more) {
  const id = await home.start('光', more);
  await home.whenStatus(id, 'ready');
  return id;
}

/** 換新課要用的老師。 */
const useDefault = async (home, id) => assert.equal((await home.api('PUT', '/api/teachers/default', { id })).status, 200);
/** 替一家模型 API 加一個來源；不會真的連出去。 */
const addOfficial = async (home, provider) => (await home.api(
  'POST', '/api/teachers', { kind: 'api', name: provider, model: 'test', api: { provider, baseUrl: '', key: 'sk-test' } },
)).json;

contract('U1 每一種來源打不打得開網址：Claude Code、Codex、Anthropic、Google 收；Antigravity、OpenAI、OpenRouter、相容服務、自己填的指令不收', () =>
  withModel({ agents: ['claude', 'codex', 'agy'] }, async (home, service) => {
  const command = path.join(home.teacher.dir, 'mine');
  fs.writeFileSync(command, COMMAND_TEACHER, { mode: 0o755 });
  const mine = (await home.api(
    'POST', '/api/teachers', { kind: 'command', name: '自己填的', command: { file: command, args: [], folders: [] } },
  )).json;
  const ids = { claude: 'claude', codex: 'codex', agy: 'agy', command: mine.id, compatible: (await addModel(home, service)).id };
  for (const provider of ['anthropic', 'openai', 'google', 'openrouter']) ids[provider] = (await addOfficial(home, provider)).id;
  const opens = [];
  for (const [name, id] of Object.entries(ids)) {
    await useDefault(home, id);
    const res = await addUrl(home, 'https://example.com/light');
    if (res.status === 201) opens.push(name);
    else assert.deepEqual([res.status, res.json.error.code, res.json.error.items[0].reason], [400, 'unreadable_by_teacher', 'url'], name);
  }
  assert.deepEqual(opens.sort(), ['anthropic', 'claude', 'codex', 'google']);
}));

contract('U4、U5 有網址教材的課中途換成 Antigravity：先說明讀不到哪一份，確認才換；老師知道能搜尋但打不開網址，查證標示不變', () => withHome({
  agents: ['claude', 'agy'],
  teacher: {
    plan(call) { call.event({
      type: 'assistant',
      message: { content: [{ type: 'tool_use', id: 't', name: 'WebFetch', input: { url: 'https://redis.io/docs/' } }] },
    }); call.event({
      type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't', content: '' }] },
    }); call.say(VALID_BLUEPRINT); },
  },
}, async (home) => {
  const { json: { id } } = await open(home, [added(await addUrl(home, 'https://example.com/light')).id]);
  assert.equal((await home.whenStatus(id, 'ready')).verified, 'verified');
  const change = (more = {}) => home.api('PATCH', `/api/lessons/${id}`, { teacher: { sourceId: 'agy' }, ...more });
  const asks = await change();
  assert.deepEqual(
    [asks.status, asks.json.error.code, asks.json.error.items.map((i) => [i.name, i.reason])],
    [409, 'confirm', [['https://example.com/light', 'url']]],
  );
  assert.equal((await change({ confirmed: true })).status, 200);
  await answer(home, id);
  await until(async () => (await home.lesson(id)).turns === 2, '第 2 回合');
  assert.equal((await home.whenStatus(id, 'ready')).verified, 'verified');
  const { agent, prompt } = home.teacher.of('turn')[1];
  assert.equal(agent, 'agy');
  assert.match(prompt, /你這次能上網查，但打不開指定的網址/);
  assert.match(home.teacher.of('turn')[0].prompt, /你這次能上網查。/);
}));

contract('T104 正在上課時匯入檔案與網址：下一回合老師收到內容與一起說的話，網址的重點補進教案', () => withHome({}, async (home) => {
  const id = await ready(home);
  added(await add(home, '補充.txt', '海市蜃樓的成因', { lessonId: id, text: '先講這個' }));
  await home.whenStatus(id, 'ready');
  const second = home.teacher.of('turn')[1];
  assert.match(second.prompt, /〈教材：補充\.txt〉\n海市蜃樓的成因/);
  assert.match(asked(second), /學習者匯入教材：補充\.txt，並說：先講這個/);
  assert.equal(home.teacher.of('revise_plan').length, 0);

  home.teacher.handlers.revise_plan = (call) => call.say(VALID_BLUEPRINT.replace('- 資料在記憶體', '- 新網頁的重點'));
  added(await addUrl(home, 'https://example.com/new', { lessonId: id }));
  await home.whenStatus(id, 'ready');
  assert.match(asked(home.teacher.of('revise_plan')[0]), /https:\/\/example\.com\/new/);
  const third = home.teacher.of('turn')[2];
  assert.match(third.prompt, /新網頁的重點/);
  assert.match(third.prompt, /〈教材：https:\/\/example\.com\/new〉/);
  assert.match(asked(third), /學習者匯入教材：https:\/\/example\.com\/new/);
  assert.match((await home.api('GET', `/api/lessons/${id}`)).json.blueprint, /新網頁的重點/);
  await answer(home, id, 3);
  await home.whenStatus(id, 'ready');
  assert.equal(home.teacher.of('revise_plan').length, 1, '補過的不再補');
  assert.deepEqual(kept(home), []);
}));

contract('T104b 老師正在寫、或正在補教案時又匯入：都不漏，接著的回合收得到內容', () => {
  const [writing, revising] = [gate(), gate()];
  return withHome({}, async (home) => {
    const id = await ready(home);
    home.teacher.handlers.turn = async (call) => {
      if (home.teacher.of('turn').length === 2) await writing.wait();
      call.commands(plainTurn(home.teacher.of('turn').length));
    };
    home.teacher.handlers.revise_plan = async (call) => {
      if (home.teacher.of('revise_plan').length === 1) await revising.wait();
      call.say(VALID_BLUEPRINT);
    };
    await answer(home, id);
    await until(() => home.teacher.of('turn').length === 2, '第二回合開始');
    added(await addUrl(home, 'https://example.com/a', { lessonId: id }));
    writing.open();
    await until(() => home.teacher.of('revise_plan').length === 1, '開始補教案');
    added(await addUrl(home, 'https://example.com/b', { lessonId: id }));
    added(await add(home, '途中.txt', '途中匯入的內容', { lessonId: id }));
    revising.open();
    await home.whenStatus(id, 'ready');
    assert.deepEqual(
      home.teacher.of('revise_plan').map((c) => asked(c).match(/example\.com\/\w/g)), [['example.com/a'], ['example.com/b']],
    );
    const last = home.teacher.of('turn').at(-1);
    assert.match(last.prompt, /途中匯入的內容/);
    for (const name of ['example.com/a', 'example.com/b', '途中.txt']) assert.ok(
      home.teacher.of('turn').some((c) => asked(c).includes(name)), `回應了 ${name}`,
    );
  });
});

contract('T104c 上課中匯入不合格的：說明原因，課堂紀錄不變、檔案不留', () => withModel({}, async (home, service) => {
  sees(home, ['claude']);
  const mine = await addModel(home, service, { maxChars: 30_000 });
  await home.api('PUT', '/api/teachers/default', { id: mine.id });
  const id = await ready(home);
  const before = events(home.lessonDir(id)).length;
  for (const [res, code] of [
    [await add(home, '圖.png', png(), { lessonId: id }), 'unreadable_by_teacher'],
    [await addUrl(home, 'https://example.com', { lessonId: id }), 'unreadable_by_teacher'],
    [await add(home, '長.txt', '字'.repeat(15_000), { lessonId: id }), 'too_long'],
    [await add(home, '壞.pdf', 'x', { lessonId: id }), 'broken'],
  ]) assert.deepEqual([res.status, res.json?.error.code], [400, code], res.text);
  assert.equal(events(home.lessonDir(id)).length, before);
  assert.deepEqual(kept(home), []);
  assert.equal((await home.lesson(id)).status, 'ready');
  assert.equal((await add(home, 'a.txt', 'x', { lessonId: '沒有這堂課' })).status, 404);
}));

contract('T104d 上完的課：再繼續上之後可以匯入，沒按之前不行', () => withHome({}, async (home) => {
  const id = await ready(home);
  await home.api('POST', `/api/lessons/${id}/events`, { kind: 'end' });
  await home.whenStatus(id, 'done');
  assert.equal((await add(home, 'a.txt', '延伸閱讀', { lessonId: id })).json.error.code, 'bad_status');
  await home.api('POST', `/api/lessons/${id}/events`, { kind: 'reopen' });
  added(await add(home, 'a.txt', '延伸閱讀', { lessonId: id }));
  await home.whenStatus(id, 'ready');
  assert.match(home.teacher.of('turn').at(-1).prompt, /延伸閱讀/);
  assert.ok(events(home.lessonDir(id)).some((e) => e.name === 'lesson_reopened'));
}));

contract('T104e 從請學習者寫的框一起交的字：算回答那一回合', () => withHome({}, async (home) => {
  home.teacher.handlers.turn = (call) => call.commands([
    ...plainTurn(1).slice(0, 2), { do: 'ask', about: 'write', task: '寫出算式', options: ['寫不出來'] },
  ]);
  const id = await ready(home);
  added(await add(home, '算式.txt', '1/2 除以 1/4', { lessonId: id, text: '我算 2', forTurn: 1 }));
  await until(() => commands(home.lessonDir(id)).some((c) => c.turn === 2), '第二回合');
  assert.equal((await home.lesson(id)).wrote[1], '我算 2');
}));

contract('T16b 接續的課教材超過上限：說明原因並列出教材；移除幾份之後可以繼續', () => withHome({}, async (home) => {
  const list = [added(await add(home, '上.txt', '字'.repeat(90_000))), added(await add(home, '下.txt', '字'.repeat(100)))];
  const id = await ready(home, { materialIds: list.map((m) => m.id) });
  const file = path.join(home.lessonDir(id), 'home.json');
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  saved.materials[1].chars = 90_000;
  fs.writeFileSync(file, JSON.stringify(saved));
  const res = await answer(home, id);
  assert.deepEqual([res.status, res.json.error.code], [409, 'over_limit']);
  assert.deepEqual(res.json.error.items.map((i) => i.id), list.map((m) => m.id));
  assert.equal((await home.api('DELETE', `/api/materials/${list[0].id}?lesson=${id}`)).status, 204);
  assert.equal(fs.existsSync(path.join(home.lessonDir(id), 'attachments', list[0].id)), false);
  assert.equal((await answer(home, id)).status, 200);
  await home.whenStatus(id, 'ready');
  assert.doesNotMatch(home.teacher.of('turn').at(-1).prompt, /上\.txt/);
}));
