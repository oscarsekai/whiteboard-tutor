// 每堂課換老師（API）：T46、T47、T50、T53、T98。畫面在 test/web/classroom/change-teacher.test.mjs。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { commands, gate, until, VALID_BLUEPRINT } from '../helpers.mjs';
import { addModel } from '../fake-model.mjs';
import { asked, COMMAND_TEACHER, plainTurn, sees } from '../fake-teacher.mjs';
import { attach, contract, fakeComputer, withHome, withModel } from '../home-helpers.mjs';

const change = (home, id, sourceId, more = {}) =>
  home.api('PATCH', `/api/lessons/${id}`, { teacher: { sourceId, ...more.teacher }, ...(more.confirmed ? { confirmed: true } : {}) });
const post = (home, id, event) => home.api('POST', `/api/lessons/${id}/events`, event);
const defaultId = async (home) => (await home.api('GET', '/api/teachers')).json.defaultId;

contract('T46 在甲課換老師：甲課下一回合由新來源回答，前面的內容都在；乙課與預設來源不變', () => withHome({ agents: ['claude', 'codex'] }, async (home) => {
  const [a, b] = [await home.start('甲課'), await home.start('乙課')];
  await home.whenStatus(a, 'ready');
  await home.whenStatus(b, 'ready');
  const res = await change(home, a, 'codex', { teacher: { model: 'codex-test', effort: 'high' } });
  assert.equal(res.status, 200, res.text);
  assert.deepEqual([res.json.teacher.sourceId, res.json.teacher.name, res.json.teacher.model, res.json.teacher.effort],
    ['codex', 'Codex', 'codex-test', 'high']);
  for (const id of [a, b]) {
    await post(home, id, { kind: 'answer', turn: 1, optionIndex: 0 });
    await home.whenStatus(id, 'ready');
  }
  const second = home.teacher.of('turn').slice(2);
  assert.deepEqual(second.map((c) => c.agent), ['codex', 'claude']);
  assert.match(second[0].prompt, /塊板書/, '前面的板書也交給新老師');
  assert.match(second[0].prompt, /甲課/);
  assert.ok(second[0].args.includes('codex-test'));
  assert.equal(await defaultId(home), 'claude');
}));

contract('T47 換成看不懂圖、不能上網的來源：先說明哪些讀不到，確認才換；換過去之後照常上課', () => withModel({}, async (home, service) => {
  sees(home, ['claude']);
  const mine = await addModel(home, service);
  const materialIds = [attach(home, { kind: 'images', name: '圖.png' }),
    attach(home, { kind: 'url',
      name: 'https://example.com/a', url: 'https://example.com/a' }), attach(home, { kind: 'text', name: '講義.txt', text: '光走直線' })];
  const id = await home.start('光', { materialIds });
  await home.whenStatus(id, 'ready');
  assert.equal(home.teacher.of('plan')[0].images.length, 1);
  const asks = await change(home, id, mine.id);
  assert.equal(asks.status, 409);
  assert.equal(asks.json.error.code, 'confirm');
  assert.deepEqual(asks.json.error.items.map((i) => [i.name, i.reason]), [['圖.png', 'image'], ['https://example.com/a', 'url']]);
  assert.equal((await home.lesson(id)).teacher.sourceId, 'claude', '還沒確認就沒有換');
  const res = await change(home, id, mine.id, { confirmed: true });
  assert.equal(res.status, 200, res.text);
  assert.equal(res.json.teacher.images, false);
  await post(home, id, { kind: 'answer', turn: 1, optionIndex: 0 });
  await home.whenStatus(id, 'ready');
  assert.match(service.requests.at(-1), /光走直線/);
}));

contract('T47b 教案還沒寫好：不能換成讀不到教材的來源；讀得到的可以', () => withModel({ agents: ['claude', 'codex'] }, async (home, service) => {
  sees(home, ['claude', 'codex']);
  home.teacher.handlers.plan = (call) => call.exit(3);
  const mine = await addModel(home, service);
  const id = await home.start('光', { materialIds: [attach(home, { kind: 'images', name: '圖.png' })] });
  await home.whenStatus(id, 'not_ready');
  const res = await change(home, id, mine.id, { confirmed: true });
  assert.equal(res.status, 409);
  assert.equal(res.json.error.code, 'unreadable_by_teacher');
  assert.deepEqual(res.json.error.items.map((i) => i.name), ['圖.png']);
  assert.equal((await change(home, id, 'codex')).status, 200);
}));

contract('T47c 教案寫好了、第一回合沒寫成：確認之後換成讀不到教材的來源，重試接著寫', () => withModel({}, async (home, service) => {
  sees(home, ['claude']);
  home.teacher.handlers.turn = (call) => call.exit(3);
  const mine = await addModel(home, service);
  const id = await home.start('光', { materialIds: [attach(home, { kind: 'images', name: '圖.png' })] });
  await home.whenStatus(id, 'not_ready');
  assert.equal((await change(home, id, mine.id, { confirmed: true })).status, 200);
  await post(home, id, { kind: 'retry' });
  await home.whenStatus(id, 'ready');
  assert.equal(home.teacher.of('plan').length, 1, '教案沒有重寫');
}));

contract('T47d 教材文字放不下：不能換並說明原因，就算確認也一樣', () => withModel({}, async (home, service) => {
  const small = await addModel(home, service, { maxChars: 20_000 });
  const id = await home.start('光', { materialIds: [attach(home, { kind: 'text', name: '長文.txt', text: '字'.repeat(30_000) })] });
  await home.whenStatus(id, 'ready');
  const res = await change(home, id, small.id, { confirmed: true });
  assert.equal(res.status, 409);
  assert.equal(res.json.error.code, 'too_long');
  assert.equal((await home.lesson(id)).teacher.sourceId, 'claude');
}));

contract('T47e 有圖片教材、新來源沒登入：說檢查沒通過，不說它讀不到圖片；重測通過後就能換', () => withHome({ agents: ['claude', 'codex'] }, async (home) => {
  sees(home, ['claude']);
  const id = await home.start('光', { materialIds: [attach(home, { kind: 'images', name: '圖.png' })] });
  await home.whenStatus(id, 'ready');
  home.teacher.handlers.check = (call) => { call.stderr('Not logged in'); call.exit(1); };
  for (let n = 0; n < 2; n++) assert.equal((await change(home, id, 'codex')).json.error.code, 'check_failed');
  sees(home, ['codex']);
  assert.equal((await home.api('POST', '/api/teachers/codex/test', {})).json.check.ok, true, '登入之後在老師設定重測');
  const res = await change(home, id, 'codex');
  assert.equal(res.status, 200, res.text);
  assert.equal(res.json.teacher.images, true);
}));

contract('T46b 老師正在寫時換：這一回合由原本的寫完，下一回合才換；備課中不能換', () => {
  const [planning, writing] = [gate(), gate()];
  return withHome({ agents: ['claude', 'codex'] }, async (home) => {
    home.teacher.handlers.plan = async (call) => { await planning.wait(); call.say(VALID_BLUEPRINT); };
    home.teacher.handlers.turn = async (call) => {
      const n = home.teacher.of('turn').length;
      const [first, ...rest] = plainTurn(n);
      call.commands([first]);
      if (n === 1) await writing.wait();
      call.commands(rest);
    };
    const id = await home.start('光');
    const early = await change(home, id, 'codex');
    assert.deepEqual([early.status, early.json.error.code], [409, 'bad_status']);
    planning.open();
    await home.whenStatus(id, 'writing');
    assert.equal((await change(home, id, 'codex')).status, 200);
    await post(home, id, { kind: 'ask', type: 'chat', text: '為什麼？' });
    writing.open();
    await until(() => commands(home.lessonDir(id)).some((c) => c.turn === 2 && c.do === 'ask'), '第二回合');
    assert.deepEqual(home.teacher.of('turn').map((c) => c.agent), ['claude', 'codex']);
  });
});

contract('T98 備課失敗後換一個能用的來源再重試：用新的來源備課成功，預設來源不變', () => withHome({ agents: ['claude', 'codex'] }, async (home) => {
  home.teacher.handlers.plan = (call) => {
    if (call.agent === 'codex') return call.say(VALID_BLUEPRINT);
    call.stderr('usage limit reached');
    call.exit(1);
  };
  const id = await home.start('光');
  assert.equal((await home.whenStatus(id, 'not_ready')).error.code, 'quota');
  const res = await change(home, id, 'codex');
  assert.equal(res.status, 200, res.text);
  assert.equal(res.json.error.code, 'teacher_changed', '原本那位的原因不再顯示');
  await post(home, id, { kind: 'retry' });
  await home.whenStatus(id, 'ready');
  assert.deepEqual(home.teacher.of('turn').map((c) => c.agent), ['codex']);
  assert.equal(await defaultId(home), 'claude');
}));

contract('T53 這堂課的來源被刪掉：說明原因、不能繼續；換一個之後可以繼續', () => withModel({}, async (home, service) => {
  const mine = await addModel(home, service);
  await home.api('PUT', '/api/teachers/default', { id: mine.id });
  const id = await home.start('光');
  await home.whenStatus(id, 'ready');
  assert.equal((await home.lesson(id)).teacherProblem, null);
  await home.api('DELETE', `/api/teachers/${mine.id}`);
  assert.equal((await home.lesson(id)).teacherProblem, 'gone');
  const answer = { kind: 'answer', turn: 1, optionIndex: 0 };
  assert.equal((await post(home, id, answer)).json.error.code, 'teacher_unavailable');
  assert.equal((await change(home, id, mine.id)).json.error.code, 'teacher_unavailable');
  assert.equal((await change(home, id, 'agy')).json.error.code, 'teacher_unavailable', '沒有安裝的也不能換');
  const res = await change(home, id, 'claude');
  assert.equal(res.json.teacherProblem, null);
  assert.equal((await post(home, id, answer)).status, 200);
  await home.whenStatus(id, 'ready');
  assert.equal(home.teacher.of('turn').length, 1);
}));

contract('T50 上到一半的課：內建 agent 更新了，下一回合之前先檢查，看圖的標示跟著更新', () => withHome({}, async (home) => {
  const id = await home.start('光');
  assert.equal((await home.whenStatus(id, 'ready')).teacher.images, false);
  const checks = home.teacher.of('check').length;
  fs.appendFileSync(path.join(home.teacher.dir, 'claude.mjs'), '\n// 新版\n');
  sees(home, ['claude']);
  const hold = gate();
  const answer = home.teacher.handlers.check;
  home.teacher.handlers.check = async (call) => { await hold.wait(); await answer(call); };
  await post(home, id, { kind: 'answer', turn: 1, optionIndex: 0 });
  await until(() => home.teacher.of('check').length > checks, '重新檢查');
  assert.equal((await home.lesson(id)).progress.step, 'check');
  assert.equal(home.teacher.of('turn').length, 1, '檢查完才寫');
  hold.open();
  assert.equal((await home.whenStatus(id, 'ready')).teacher.images, true);
}));

contract('T50 上到一半的課：自己填的腳本內容變了，下一回合之前重新檢查', async () => {
  const pc = fakeComputer();
  const dir = path.dirname(pc.plant('開放/readme.txt'));
  const log = path.join(dir, 'steps.txt');
  const script = pc.plant('開放/teacher.sh',
    COMMAND_TEACHER.replace('prompt=$(cat)',
      `prompt=$(cat)\ncase "$prompt" in *格式測試*) echo 檢查 >> '${log}' ;; *) echo 上課 >> '${log}' ;; esac`));
  const steps = () => fs.readFileSync(log, 'utf8').trim().split('\n');
  await withHome({ h: pc.h, agents: [] }, async (home) => {
    const mine = (
      await home.api('POST', '/api/teachers', { kind: 'command', command: { file: '/bin/sh', args: [script], folders: [dir] } })).json;
    await home.api('PUT', '/api/teachers/default', { id: mine.id });
    const id = await home.start('光');
    await home.whenStatus(id, 'ready');
    assert.deepEqual(steps(), ['檢查', '上課', '上課']);
    fs.appendFileSync(script, '\n# 改過\n');
    await post(home, id, { kind: 'answer', turn: 1, optionIndex: 0 });
    await home.whenStatus(id, 'ready');
    assert.deepEqual(steps(), ['檢查', '上課', '上課', '檢查', '上課']);
  });
});

contract('T50 換了這堂課的模型：下一次呼叫前先檢查那個模型；沒過就中斷，換回來可以接著上', () => withHome({}, async (home) => {
  const id = await home.start('光');
  await home.whenStatus(id, 'ready');
  home.teacher.handlers.check = (call) => {
    if (!call.args.includes('壞模型')) return home.teacher.defaults.check(call);
    call.stderr('model 壞模型 not found');
    call.exit(1);
  };
  await change(home, id, 'claude', { teacher: { model: '壞模型' } });
  await post(home, id, { kind: 'answer', turn: 1, optionIndex: 0 });
  assert.equal((await home.whenStatus(id, 'interrupted')).error.code, 'model');
  await change(home, id, 'claude', { teacher: { model: '' } });
  await post(home, id, { kind: 'retry' });
  await home.whenStatus(id, 'ready');
  assert.match(asked(home.teacher.of('turn').at(-1)), /繼續/, '重試時還記得剛才的回答');
}));

contract('T30d 正在寫時換了老師，原本那位才失敗：不把它的原因算到新老師頭上', () => withHome({ agents: ['claude', 'codex'] }, async (home) => {
  const hold = gate();
  home.teacher.handlers.turn = async (call) => {
    if (call.agent !== 'claude') return home.teacher.defaults.turn(call);
    call.commands(plainTurn(1).slice(0, 1));
    await hold.wait();
    call.stderr('Not logged in');
    call.exit(1);
  };
  const id = await home.start('光');
  await home.whenStatus(id, 'writing');
  assert.equal((await change(home, id, 'codex')).status, 200);
  hold.open();
  assert.equal((await home.whenStatus(id, 'interrupted')).error.code, 'teacher_changed');
  await post(home, id, { kind: 'retry' });
  await home.whenStatus(id, 'ready');
}));

/** 有圖片的課正在換成 codex，看圖測試停著。回傳那個請求與放行的函式。 */
async function changing(home) {
  sees(home, ['claude']);
  const id = await home.start('光', { materialIds: [attach(home, { kind: 'images', name: '圖.png' })] });
  await home.whenStatus(id, 'ready');
  const hold = gate();
  const answer = home.teacher.handlers.check;
  home.teacher.handlers.check = async (call) => { if (call.agent === 'codex') await hold.wait(); await answer(call); };
  const slow = change(home, id, 'codex', { confirmed: true });
  await until(() => home.teacher.of('check').some((c) => c.agent === 'codex'), '在測看圖');
  return { id, slow, open: hold.open };
}

contract('T46c 看圖還在測時，另一個分頁換了別的老師：先按的測完不會蓋掉後按的', () => withHome({ agents: ['claude', 'codex', 'agy'] }, async (home) => {
  const { id, slow, open } = await changing(home);
  assert.equal((await change(home, id, 'agy', { confirmed: true })).status, 200);
  open();
  const res = await slow;
  assert.deepEqual([res.status, res.json.error.code], [409, 'changed_elsewhere']);
  assert.equal((await home.lesson(id)).teacher.sourceId, 'agy');
}));

contract('T47f 看圖還在測時那個來源不能用了：說不能用，沒有換過去', () => withHome({ agents: ['claude', 'codex'] }, async (home) => {
  const { id, slow, open } = await changing(home);
  fs.rmSync(path.join(home.teacher.dir, 'codex'));
  open();
  const res = await slow;
  assert.deepEqual([res.status, res.json.error.code], [409, 'teacher_unavailable']);
  assert.equal((await home.lesson(id)).teacher.sourceId, 'claude');
}));
