// 執行一次：交給它記憶體裡的假 AI 與課程，不開 server。逾時、中斷、檢查 AI、補教案、重寫各得到什麼結果。
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { startRun } from '../../server/classroom/run/index.ts';
import { readTimes } from '../../server/classroom/settings.ts';
import { TeacherFailure } from '../../server/teacher/index.ts';
import { choices, say, VALID_BLUEPRINT, write } from '../helpers.mjs';

const LONG = { stall: 60_000, quiet: 60_000, prepare: 60_000, turn: 60_000 };
const NEW_PLAN = VALID_BLUEPRINT.replace(/\n*$/, '\n\n補上新的重點。\n');
const TURN = [say('開始'), write('a', '<p>第一塊</p>', 'board', '白板'), choices()];
const FINAL = [say('今天學到這些'), write('summary', '<p>重點</p>', 'board', '白板')];
const lines = (commands) => commands.map((c) => `${JSON.stringify(c)}\n`).join('');
/** 等到條件成立。 */
async function until(fn, what) {
  for (const end = Date.now() + 10_000; !fn(); await wait(5)) assert.ok(Date.now() < end, `等不到：${what}`);
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** 停掉之前什麼都不做。 */
const untilStopped = (signal) => new Promise((r) => (signal.aborted ? r() : signal.addEventListener('abort', r, { once: true })));

/**
 * 記憶體裡的假 AI。steps 照步驟給：文字，或收到 (第幾次, signal, job) 的 async generator，吐出文字。
 * check 是測試的結果；沒給時當成測過了。
 */
function fakeAi(steps, { check, images = true, canOpenUrls = true } = {}) {
  const jobs = [];
  let checked = check ? null : { ok: true };
  return {
    jobs,
    count: (step) => jobs.filter((j) => j.step === step).length,
    abilities: () => ({ canSearch: true, canOpenUrls, images, maxChars: 1e6 }),
    checked: () => checked,
    failure: () => '它沒有通過',
    async check(_teacher, signal) {
      checked = await check(signal);
      return checked;
    },
    async* work(_teacher, _lesson, job, signal) {
      jobs.push(job);
      const given = steps[job.step];
      if (typeof given === 'string') yield { type: 'text', text: given };
      else for await (const text of given(this.count(job.step), signal, job)) yield { type: 'text', text };
    },
  };
}

/** 記憶體裡的一堂課。 */
function fakeLesson({ blueprint = null, materials = [], newUrls = [], events = [] } = {}) {
  const kept = { blueprint, newUrls, commands: [], began: 0 };
  const lesson = () => ({
    title: '季風', language: 'zh-Hant', input: '季風', mode: 'topic', detail: null, daysSinceOpened: 0, tutor: 'wen', ownTutor: null,
    tone: null, blueprint: kept.blueprint, commands: kept.commands, events, materials: [],
  });
  return {
    kept,
    now: () => ({ lesson: lesson(), materials, newUrls: kept.newUrls, webSources: [] }),
    async planned(plan) { kept.blueprint = plan.text; },
    async revised(urls, plan) {
      if (plan) kept.blueprint = plan.text;
      kept.newUrls = kept.newUrls.filter((u) => !urls.includes(u));
    },
    openTurn: (kind) => ({ lesson: lesson(), turn: { index: 1, kind, from: 0, upTo: 7 } }),
    async write(act) { act({ commands() {} }); },
    began() { kept.began += 1; },
    wrote() {},
  };
}

/** 開始執行。seen 是途中每次說的進度；times 沒給的都長到不會發生。 */
function run(kind, ai, { lesson = fakeLesson(kind === 'prepare' ? {} : { blueprint: VALID_BLUEPRINT }), times } = {}) {
  const seen = [];
  let started = null;
  const changed = () => { if (started) seen.push({ ...started.progress }); };
  const teacher = { sourceId: 'fake', model: '', effort: '' };
  started = startRun({ kind, ai, lesson, teacher, times: { ...LONG, ...times }, hasImageKey: () => false, changed });
  return { run: started, seen, kept: lesson.kept };
}
const failed = (code, detail = '') => ({ end: 'failed', code, detail });
const DONE = { end: 'done', upTo: 7 };
/** 寫一條之後停住，直到被停掉。 */
async function* stuck(_n, signal) {
  yield lines(TURN.slice(0, 2));
  await untilStopped(signal);
}

const timers = () => process.getActiveResourcesInfo().filter((r) => r === 'Timeout').length;
let before = 0;
beforeEach(() => (before = timers()));
afterEach(() => assert.equal(timers(), before, '沒有留下計時器'));

test('T27 時間上限的預設值：90 秒顯示還在等、5 分鐘停；備課 15 分鐘、一回合 10 分鐘、測 AI 每項 2 分鐘', () => {
  const { stall, quiet, prepare, turn, check } = readTimes();
  assert.deepEqual([stall, quiet, prepare, turn, check].map((ms) => ms / 1000), [90, 300, 900, 600, 120]);
});

test('T27 備課順利：教案存好、第一條出現時備課才結束，進度依序往前', async () => {
  const { run: r, seen, kept } = run('prepare', fakeAi({ plan: VALID_BLUEPRINT, turn: lines(TURN) }));
  assert.deepEqual(await r.result, DONE);
  assert.equal(kept.blueprint, VALID_BLUEPRINT);
  assert.equal(kept.began, 1);
  assert.deepEqual(seen.map((p) => p.step), ['materials', 'plan', 'board', 'turn']);
  assert.equal(kept.commands.length, 3);
});

test('T27 一段時間沒有輸出：先顯示還在等、不停下；到上限才停，原因是沒有回應', async () => {
  const { run: r, seen } = run('turn', fakeAi({ turn: stuck }), { times: { stall: 100, quiet: 500 } });
  let ended = false;
  void r.result.then(() => (ended = true));
  await until(() => r.progress.stalled, '顯示還在等');
  assert.equal(ended, false);
  assert.deepEqual(await r.result, failed('quiet'));
  assert.equal(seen.filter((p) => p.stalled).length, 1);
});

test('T27 按繼續等：沒有輸出的時間重新算', async () => {
  const { run: r } = run('turn', fakeAi({ turn: stuck }), { times: { stall: 100, quiet: 600 } });
  await until(() => r.progress.stalled, '顯示還在等');
  const pressed = Date.now();
  r.keepWaiting();
  assert.equal(r.progress.stalled, false);
  assert.deepEqual(await r.result, failed('quiet'));
  assert.ok(Date.now() - pressed >= 600);
});

test('T27 總時間到上限：一直有輸出也停，原因是太久；測 AI 的時間不算在內', async () => {
  async function* chatter(_n, signal) {
    while (!signal.aborted) {
      yield '想一想\n';
      await wait(20);
    }
  }
  assert.deepEqual(await run('turn', fakeAi({ turn: chatter }), { times: { stall: 200, turn: 300 } }).run.result, failed('slow'));
  assert.deepEqual(await run('prepare', fakeAi({ plan: chatter }), { times: { stall: 200, prepare: 300 } }).run.result, failed('slow'));

  const check = async () => {
    await wait(1300);
    return { ok: true, items: [] };
  };
  const { run: r, seen } = run('turn', fakeAi({ turn: lines(TURN) }, { check }), { times: { stall: 200, turn: 1000 } });
  assert.deepEqual(await r.result, DONE);
  assert.ok(seen.some((p) => p.step === 'check' && p.checking));
});

test('T27 學習者按停止：等 AI 真的結束才有結果，原因是被停掉；結束得慢也不會改說成太久', async () => {
  let closed = false;
  async function* slowToClose(_n, signal) {
    yield lines(TURN.slice(0, 2));
    await untilStopped(signal);
    await wait(500);
    closed = true;
  }
  const { run: r, kept } = run('turn', fakeAi({ turn: slowToClose }), { times: { stall: 80, quiet: 300, turn: 300 } });
  await until(() => kept.commands.length === 2, '寫了兩條');
  r.stop();
  assert.deepEqual(await r.result, { end: 'stopped' });
  assert.equal(closed, true);
});

test('T27 教案一直不合格：重寫 2 次後停在備課，列出缺什麼', async () => {
  const ai = fakeAi({ plan: '# 只有標題\n' });
  const { run: r, kept } = run('prepare', ai);
  const result = await r.result;
  assert.deepEqual([result.end, result.code], ['failed', 'bad_plan']);
  assert.equal(result.detail, ai.jobs.at(-1).previous.problems.join('\n'));
  assert.equal(ai.count('plan'), 3);
  assert.equal(kept.blueprint, null);
});

test('T27 教案第一次不合格、重寫後合格：照常往下上課', async () => {
  const ai = fakeAi({ async* plan(n) { yield n === 1 ? '# 只有標題\n' : VALID_BLUEPRINT; }, turn: lines(TURN) });
  const { run: r, kept } = run('prepare', ai);
  assert.deepEqual(await r.result, DONE);
  assert.equal(kept.blueprint, VALID_BLUEPRINT);
  assert.equal(ai.count('plan'), 2);
});

test('T27 一條指令都沒寫成：停下，附上 AI 說了什麼', async () => {
  assert.deepEqual(await run('turn', fakeAi({ turn: '我不會寫。\n' })).run.result, failed('no_content', '我不會寫。'));
});

test('T27 備課時有讀不到的教材：停在備課，說是哪幾份，沒有叫 AI 寫', async () => {
  const material = (kind, name) => ({ id: name, name, kind, chars: 0, images: 0, at: '' });
  const materials = [material('text', '筆記.txt'), material('images', '照片.png'), material('url', 'https://example.com/a')];
  const ai = fakeAi({}, { images: false, canOpenUrls: false });
  const { run: r } = run('prepare', ai, { lesson: fakeLesson({ materials }) });
  assert.deepEqual(await r.result, failed('unreadable', '照片.png、https://example.com/a'));
  assert.deepEqual(ai.jobs, []);
});

test('T27 備課時測 AI 沒通過：停在備課，說真正的原因；只有看圖沒過不算', async () => {
  const blind = { id: 'vision', ok: false, code: null, detail: '' };
  const bad = (id, code, detail) => async () => ({ ok: false, items: [blind, { id, ok: false, code, detail }] });
  assert.deepEqual(await run('prepare', fakeAi({}, { check: bad('start', 'login', '請先登入') })).run.result, failed('login', '請先登入'));
  assert.deepEqual(await run('prepare', fakeAi({}, { check: bad('tools', null, '工具沒關') })).run.result, failed('check_failed', '它沒有通過'));
});

test('T27 補教案成功：教案換成新的，接著寫這一回合', async () => {
  const ai = fakeAi({ revise_plan: NEW_PLAN, turn: lines(TURN) });
  const { run: r, kept } = run('turn', ai, { lesson: fakeLesson({ blueprint: VALID_BLUEPRINT, newUrls: ['https://example.com/a'] }) });
  assert.deepEqual(await r.result, DONE);
  assert.equal(kept.blueprint, NEW_PLAN);
  assert.deepEqual(kept.newUrls, []);
  assert.deepEqual(ai.jobs.map((j) => j.step), ['revise_plan', 'turn']);
});

test('T27 補教案失敗：最多再寫 2 次，教案不變，照常寫這一回合；網址不再補', async () => {
  const ai = fakeAi({ revise_plan: '# 壞的\n', plan: '# 還是壞的\n', turn: lines(TURN) });
  const { run: r, kept } = run('turn', ai, { lesson: fakeLesson({ blueprint: VALID_BLUEPRINT, newUrls: ['https://example.com/a'] }) });
  assert.deepEqual(await r.result, DONE);
  assert.equal(kept.blueprint, VALID_BLUEPRINT);
  assert.deepEqual(kept.newUrls, []);
  assert.deepEqual(ai.jobs.map((j) => j.step), ['revise_plan', 'plan', 'plan', 'turn']);
});

test('T27 AI 當掉、登入失效、服務回錯誤：停下，原因照它說的；程式自己的錯誤丟出來', async () => {
  for (const [code, detail] of [['crashed', '結束碼 3'], ['login', '登入過期'], ['network', '連不上']]) {
    const ai = fakeAi({ async* turn() { yield lines(TURN.slice(0, 2)); throw new TeacherFailure(code, detail); } });
    const { run: r, kept } = run('turn', ai);
    assert.deepEqual(await r.result, failed(code, detail));
    assert.equal(kept.commands.length, 2, '寫好的留著');
  }
  await assert.rejects(run('turn', fakeAi({ async* turn() { throw new Error('程式錯了'); } })).run.result, /程式錯了/);
});

test('T27 收尾：寫出重點整理才算好；沒寫出來、太久、停下各有原因', async () => {
  assert.deepEqual(await run('final', fakeAi({ final: lines(FINAL) })).run.result, DONE);
  assert.deepEqual(await run('final', fakeAi({ final: lines(FINAL.slice(0, 1)) })).run.result, failed('no_summary'));
  const slow = { final: stuck };
  assert.deepEqual(await run('final', fakeAi(slow), { times: { stall: 80, turn: 200 } }).run.result, failed('slow'));
  const { run: r } = run('final', fakeAi(slow));
  r.stop();
  assert.deepEqual(await r.result, { end: 'stopped' });
});
