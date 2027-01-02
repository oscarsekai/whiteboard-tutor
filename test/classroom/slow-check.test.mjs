// 測 AI 看不看得懂圖要等幾分鐘：等的時候結束、刪除、換 AI 會怎樣。從首頁外面測。
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createCanvas } from '@napi-rs/canvas';
import { events, gate, newLesson, sendTurn, until } from '../helpers.mjs';
import { startServer } from '../server-helpers.mjs';
import { attach, contract, withHome } from '../home-helpers.mjs';
import { digitsIn, plainTurn } from '../fake-teacher.mjs';
import { rejecting } from '../teacher/teacher-helpers.mjs';

const AGENTS = ['claude', 'codex'];
const png = createCanvas(20, 20).toBuffer('image/png');
const post = (home, id, event) => home.api('POST', `/api/lessons/${id}/events`, event);
const change = (home, id, sourceId, more = {}) => home.api('PATCH', `/api/lessons/${id}`, { teacher: { sourceId }, ...more });
const addImage = (home, id) =>
  home.api('POST', '/api/materials', { kind: 'file', name: '圖.png', data: png.toString('base64'), lessonId: id });
/** 還沒開課、已經附好的一張圖。 */
const attachImage = (home) => attach(home, { kind: 'images', name: '圖.png' });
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

/** 開一堂附圖的課；沒開成就是它的說明。 */
const startWithImage = (home) => home.api('POST', '/api/lessons', { topic: '光', mode: 'topic', materialIds: [attachImage(home)] });
const UNKNOWN = [409, 'check_failed', '檢查老師時沒有通過，還不知道它看不看得懂圖'];

contract('T28 發問、附教材時測試因為沒登入而失敗：說是沒登入、要怎麼做，不說它讀不到圖，按確認也不能跳過', () =>
  withHome({ agents: AGENTS }, async (home) => {
    const { id, slow, open } = await asking(home);
    home.teacher.handlers.check = (call) => { call.stderr('Not logged in'); call.exit(1); };
    updated(home, 'codex');
    open();
    await slow;
    const why = [409, 'agent_login', '還沒登入，或登入過期了。請在終端機登入後再測一次。'];
    assert.deepEqual(refusal(await post(home, id, { kind: 'ask', type: 'chat', text: '再問', confirmed: true })), why);
    assert.deepEqual(refusal(await addImage(home, id)), why);
    assert.deepEqual(kept(home), []);
  }));

contract('T28 沒登入、額度用完、型號不能用、連不上：各說各的原因；認不出來的照樣說檢查沒通過。處理好之後再附一次就重測', () =>
  withHome({ agents: AGENTS }, async (home) => {
    for (const agent of AGENTS) {
      assert.equal((await home.api('PUT', '/api/teachers/default', { id: agent })).status, 200);
      const id = await home.start('光');
      await home.whenStatus(id, 'ready');
      updated(home, agent);
      for (const [text, why] of [
        ['Not logged in', [409, 'agent_login', '還沒登入，或登入過期了。請在終端機登入後再測一次。']],
        ['usage limit reached', [409, 'agent_quota', '這個帳號的額度用完了。']],
        ['There is an issue with the selected model (x)', [409, 'agent_model', '這個模型不能用，請確認模型名稱。']],
        ['connect ECONNREFUSED 127.0.0.1:9', [409, 'agent_network', '連不到網路上的服務。']],
        ['segmentation fault', UNKNOWN],
      ]) {
        home.teacher.handlers.check = (call) => { call.stderr(text); call.exit(1); };
        assert.deepEqual(refusal(await addImage(home, id)), why, `${agent}：${text}`);
      }
      vision(home, { sees: AGENTS });
      assert.equal((await addImage(home, id)).status, 201, `${agent}：處理好了`);
      delete home.teacher.handlers.check;
    }
  }));

contract('T28 只有看圖那一項因為沒登入、額度、連線沒測成：說原因，不當成看不懂圖；下次再測。型號不收圖片就是看不懂', () =>
  withHome({ agents: AGENTS }, async (home) => {
    const visionFails = (text) => (call) => {
      if (!call.images.length) return home.teacher.defaults.check(call);
      call.stderr(text);
      call.exit(1);
    };
    for (const [text, code] of [
      ['oauth token has expired', 'agent_login'], ['usage limit reached', 'agent_quota'], ['fetch failed', 'agent_network'],
    ]) {
      home.teacher.handlers.check = visionFails(text);
      assert.equal(refusal(await startWithImage(home))[1], code, text);
    }
    home.teacher.handlers.check = visionFails('image input: model not supported');
    assert.equal(refusal(await startWithImage(home))[1], 'unreadable_by_teacher');
    updated(home, 'claude');
    vision(home, { sees: ['claude'] });
    assert.equal((await startWithImage(home)).status, 201);
  }));

contract('T28 五種模型 API：key 不對、額度用完、型號不能用、連不上都說得出來，不叫學習者去終端機登入，說明裡沒有 key；認不出來的照舊', async () => {
  const service = await rejecting();
  const urls = Object.fromEntries(['ANTHROPIC', 'OPENAI', 'GOOGLE', 'OPENROUTER'].map((p) => [`WHITEBOARD_TUTOR_${p}_URL`, service.url]));
  const KEY = 'sk-very-secret-key-123';
  let closed = false;
  try {
    await withHome({ agents: [], env: urls }, async (home) => {
      const ids = {};
      for (const provider of ['anthropic', 'openai', 'google', 'openrouter', 'compatible']) {
        const api = { provider, baseUrl: provider === 'compatible' ? service.url : '', key: KEY };
        ids[provider] = (await home.api('POST', '/api/teachers', { kind: 'api', name: provider, model: 'm-9', api })).json.id;
      }
      const says = async (why) => {
        for (const [provider, id] of Object.entries(ids)) {
          // 預設的不收測過沒通過的；改一下設定，之前測的就不算
          await home.api('PUT', `/api/teachers/${id}`, { model: `m-${crypto.randomUUID()}` });
          assert.equal((await home.api('PUT', '/api/teachers/default', { id })).status, 200);
          const res = await startWithImage(home);
          assert.deepEqual(refusal(res), why, provider);
          assert.ok(!res.text.includes(KEY), provider);
        }
      };
      for (const [status, why] of [
        [401, [409, 'api_login', 'API key 不對，或沒有權限。']], [403, [409, 'api_login', 'API key 不對，或沒有權限。']],
        [402, [409, 'api_quota', '這個帳號的額度用完了。']], [404, [409, 'api_model', '這個模型不能用，請確認模型名稱。']], [418, UNKNOWN],
      ]) {
        service.refuse(status, status === 418 ? 'teapot' : 'no');
        await says(why);
      }
      await service.close();
      closed = true;
      await says([409, 'api_network', '連不到這個服務，請確認網址，以及服務有沒有在跑。']);
    });
  } finally {
    if (!closed) await service.close();
  }
});
