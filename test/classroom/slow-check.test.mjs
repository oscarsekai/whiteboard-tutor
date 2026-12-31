// 測 AI 看不看得懂圖要等幾分鐘：等的時候結束、刪除、換 AI 會怎樣。從首頁外面測。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createCanvas } from '@napi-rs/canvas';
import { events, newLesson, sendTurn } from '../helpers.mjs';
import { startServer } from '../server-helpers.mjs';
import { contract, withHome } from '../home-helpers.mjs';
import { digitsIn, gate, plainTurn, until } from '../fake-teacher.mjs';

const AGENTS = ['claude', 'codex'];
const png = createCanvas(20, 20).toBuffer('image/png');
const post = (home, id, event) => home.api('POST', `/api/lessons/${id}/events`, event);
const change = (home, id, sourceId, more = {}) => home.api('PATCH', `/api/lessons/${id}`, { teacher: { sourceId }, ...more });
const addImage = (home, id) =>
  home.api('POST', '/api/materials', { kind: 'file', name: '圖.png', data: png.toString('base64'), lessonId: id });
const refusal = (res) => [res.status, res.json.error.code, res.json.error.message];
const unread = (res) => [res.status, res.json.error.code, res.json.error.items.map((i) => [i.name, i.reason])];
const materialsOf = async (home, id) => (await home.lesson(id)).materials.map((m) => m.name);
/** 還沒開課的教材，存著哪幾份。 */
const kept = (home) => {
  const dir = path.join(home.h.home, 'materials');
  return fs.existsSync(dir) ? fs.readdirSync(dir) : [];
};
const visionTests = (home, agent) => home.teacher.of('check').filter((c) => c.agent === agent && c.images.length).length;

/** 這一家更新了，之前測過的不算。 */
const updated = (home, agent) => fs.appendFileSync(path.join(home.teacher.dir, `${agent}.mjs`), '\n// 新版\n');

/** 哪幾家看得懂圖；held 那一家的看圖測試停著，回傳放行的函式。 */
function vision(home, { sees = [], held }) {
  const hold = gate();
  home.teacher.handlers.check = async (call) => {
    if (!call.images.length) return home.teacher.defaults.check(call);
    if (call.agent === held) await hold.wait();
    call.say(sees.includes(call.agent) ? await digitsIn(call.images[0].data) : '看不到');
  };
  return hold.open;
}
/** 上到第一回合、換成還沒測過的 codex 的課，正在附圖片，看圖測試停著。 */
async function attaching(home, sees = ['codex']) {
  const open = vision(home, { sees, held: 'codex' });
  const id = await home.start('光');
  await home.whenStatus(id, 'ready');
  assert.equal((await change(home, id, 'codex')).status, 200);
  const slow = addImage(home, id);
  await until(() => visionTests(home, 'codex') === 1, '在測看圖');
  return { id, slow, open };
}
/** 在終端機的白板頁匯入一張圖，再關掉白板 server。 */
async function importThere(home, dir, name) {
  const server = await startServer(home.h, dir);
  try {
    const res = await fetch(`${server.url}material/file?name=${encodeURIComponent(name)}`, { method: 'POST', body: png });
    assert.equal(res.status, 200);
  } finally {
    await server.stop();
  }
}
/** 在終端機匯入過圖片的課，正從網頁發問，預設的 codex 看圖測試停著。 */
async function asking(home, sees = ['codex']) {
  const open = vision(home, { sees, held: 'codex' });
  assert.equal((await home.api('PUT', '/api/teachers/default', { id: 'codex' })).status, 200);
  const dir = newLesson(home.h, '終端機的課');
  sendTurn(home.h, dir, plainTurn(1));
  await importThere(home, dir, '照片.png');
  const id = path.basename(dir);
  const slow = post(home, id, { kind: 'ask', type: 'chat', text: '這是什麼' });
  await until(() => visionTests(home, 'codex') === 1, '在測看圖');
  return { id, dir, slow, open };
}
/** 收尾停著，回傳放行的函式。 */
function holdFinal(home) {
  const hold = gate();
  home.teacher.handlers.final = async (call) => {
    await hold.wait();
    home.teacher.defaults.final(call);
  };
  return hold.open;
}

contract('T25 附圖片正在測看圖時按結束：馬上開始收尾，測完後說現在不能匯入，教材沒有加進去也沒有留下', () =>
  withHome({ agents: AGENTS }, async (home) => {
    const finish = holdFinal(home);
    const { id, slow, open } = await attaching(home);
    assert.equal((await post(home, id, { kind: 'end' })).status, 200);
    assert.equal((await home.lesson(id)).status, 'closing', '還沒測完就開始收尾');
    open();
    assert.deepEqual(refusal(await slow), [409, 'bad_status', '現在不能匯入教材']);
    finish();
    await home.whenStatus(id, 'done');
    assert.deepEqual(await materialsOf(home, id), []);
    assert.deepEqual(kept(home), []);
  }));

contract('T25 附圖片正在測看圖時刪除這堂課：不用等，測完後說找不到這堂課，教材沒有留下', () =>
  withHome({ agents: AGENTS }, async (home) => {
    const { id, slow, open } = await attaching(home);
    assert.equal((await home.api('DELETE', `/api/lessons/${id}`)).status, 204);
    assert.equal((await home.api('GET', `/api/lessons/${id}`)).status, 404);
    open();
    assert.deepEqual(refusal(await slow), [404, 'not_found', '找不到這堂課']);
    assert.deepEqual(kept(home), []);
  }));

contract('T25 發問正在等測看圖時按結束：馬上開始收尾，測完後說現在不能發問，問題沒有記下來', () =>
  withHome({ agents: AGENTS }, async (home) => {
    const finish = holdFinal(home);
    const { id, dir, slow, open } = await asking(home);
    assert.equal((await post(home, id, { kind: 'end' })).status, 200);
    assert.equal((await home.lesson(id)).status, 'closing');
    open();
    assert.deepEqual(refusal(await slow), [409, 'bad_status', '現在不能發問']);
    finish();
    await home.whenStatus(id, 'done');
    assert.ok(!events(dir).some((e) => e.text === '這是什麼'));
  }));

contract('T25 發問正在等測看圖時刪除這堂課：不用等，測完後說找不到這堂課', () => withHome({ agents: AGENTS }, async (home) => {
  const { id, slow, open } = await asking(home);
  assert.equal((await home.api('DELETE', `/api/lessons/${id}`)).status, 204);
  open();
  assert.deepEqual(refusal(await slow), [404, 'not_found', '找不到這堂課']);
}));

contract('T25 換 AI 正在等測看圖時按結束或刪除：不用等，測完後都沒有換', () => withHome({ agents: AGENTS }, async (home) => {
  const finish = holdFinal(home);
  const ready = async (topic) => {
    vision(home, { sees: ['claude'] });
    const id = await home.start(topic);
    await home.whenStatus(id, 'ready');
    assert.equal((await addImage(home, id)).status, 201);
    await home.whenStatus(id, 'ready');
    return id;
  };
  const one = await ready('甲課');
  const two = await ready('乙課');
  const open = vision(home, { sees: ['claude', 'codex'], held: 'codex' });
  const slow = [change(home, one, 'codex'), change(home, two, 'codex')];
  await until(() => visionTests(home, 'codex') === 1, '在測看圖');
  assert.equal((await post(home, one, { kind: 'end' })).status, 200);
  assert.equal((await home.lesson(one)).status, 'closing');
  assert.equal((await home.api('DELETE', `/api/lessons/${two}`)).status, 204);
  open();
  assert.deepEqual(refusal(await slow[0]), [409, 'bad_status', '老師正在備課或收尾，等它寫完再換']);
  assert.deepEqual(refusal(await slow[1]), [404, 'not_found', '找不到這堂課']);
  finish();
  assert.equal((await home.whenStatus(one, 'done')).teacher.sourceId, 'claude');
}));

contract('T26 附圖片等測看圖時，另一個分頁換了 AI：用新的那位判斷，看得懂就收下', () => withHome({ agents: AGENTS }, async (home) => {
  const { id, slow, open } = await attaching(home, ['codex', 'claude']);
  assert.equal((await change(home, id, 'claude')).status, 200);
  open();
  assert.equal((await slow).status, 201);
  await home.whenStatus(id, 'ready');
  assert.deepEqual(await materialsOf(home, id), ['圖.png']);
}));

contract('T26 換成看不懂圖的：拒絕並說是哪一份，檔案不留', () => withHome({ agents: AGENTS }, async (home) => {
  const { id, slow, open } = await attaching(home, ['codex']);
  assert.equal((await change(home, id, 'claude')).status, 200);
  open();
  assert.deepEqual(unread(await slow), [400, 'unreadable_by_teacher', [['圖.png', 'image']]]);
  assert.deepEqual(await materialsOf(home, id), []);
  assert.deepEqual(kept(home), []);
}));

contract('T26 換成還沒測過的：先測再判斷', () => withHome({ agents: AGENTS }, async (home) => {
  const { id, slow, open } = await attaching(home, ['codex', 'claude']);
  updated(home, 'claude');
  assert.equal((await change(home, id, 'claude')).status, 200);
  const tested = visionTests(home, 'claude');
  open();
  assert.equal((await slow).status, 201);
  assert.equal(visionTests(home, 'claude'), tested + 1);
  await home.whenStatus(id, 'ready');
}));

contract('T26 發問等測看圖時換了 AI、又從終端機收下一張圖：用新的 AI 判斷，沒測過的也要確認，不再等測試', () =>
  withHome({ agents: AGENTS }, async (home) => {
    const { id, dir, slow, open } = await asking(home, ['codex', 'claude']);
    assert.equal((await change(home, id, 'claude')).status, 200);
    updated(home, 'claude');
    await importThere(home, dir, '第二張.png');
    const tested = visionTests(home, 'claude');
    open();
    assert.deepEqual(unread(await slow), [409, 'confirm', [['第二張.png', 'image']]]);
    assert.equal(visionTests(home, 'claude'), tested);
    const ask = { kind: 'ask', type: 'chat', text: '這是什麼', confirmed: true };
    assert.equal((await post(home, id, ask)).status, 200);
    await home.whenStatus(id, 'ready');
    assert.equal((await post(home, id, { ...ask, confirmed: false })).status, 200, '確認過就不再問');
  }));

contract('T28 發問、附教材時測試因為沒登入而失敗：說檢查沒通過，不說它讀不到圖，按確認也不能跳過', () =>
  withHome({ agents: AGENTS }, async (home) => {
    const { id, slow, open } = await asking(home);
    home.teacher.handlers.check = (call) => { call.stderr('Not logged in'); call.exit(1); };
    updated(home, 'codex');
    open();
    await slow;
    const why = [409, 'check_failed', '檢查老師時沒有通過，還不知道它看不看得懂圖'];
    assert.deepEqual(refusal(await post(home, id, { kind: 'ask', type: 'chat', text: '再問', confirmed: true })), why);
    assert.deepEqual(refusal(await addImage(home, id)), why);
    assert.deepEqual(kept(home), []);
  }));
