// 附教材開課、上課中匯入（API）：T11–T18、T97、T102、T104。畫面在 home-materials-page.test.mjs。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createCanvas } from '@napi-rs/canvas';
import { commands, events, VALID_BLUEPRINT } from './helpers.mjs';
import { addModel, asked, COMMAND_TEACHER, contract, encryptedPdf, gate, pdf, plainTurn, sees, until, withHome, withModel } from './home-helpers.mjs';

const base64 = (data) => Buffer.from(data).toString('base64');
const add = (home, name, data, more = {}) => home.api('POST', '/api/materials', { kind: 'file', name, data: base64(data), ...more });
const addUrl = (home, url, more = {}) => home.api('POST', '/api/materials', { kind: 'url', url, ...more });
const open = (home, materialIds, topic = '光') => home.api('POST', '/api/lessons', { topic, mode: 'topic', materialIds });
const answer = (home, id, turn = 1) => home.api('POST', `/api/lessons/${id}/events`, { kind: 'answer', turn, optionIndex: 0 });
const lessons = async (home) => (await home.api('GET', '/api/lessons')).json.lessons;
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

contract('T11 附文字檔開課：備課與回合都收到內容，收到的資料裡沒有本機路徑', () => withHome({}, async (home) => {
  const m = added(await add(home, '/Users/someone/秘密/筆記.txt', '光在水裡走得比較慢'));
  assert.deepEqual([m.kind, m.name, m.chars, m.images], ['text', '筆記.txt', 9, 0]);
  const { json: { id } } = await open(home, [m.id]);
  await home.whenStatus(id, 'ready');
  for (const step of ['plan', 'turn']) {
    const { prompt } = home.teacher.of(step)[0];
    assert.match(prompt, /〈教材：筆記\.txt〉\n光在水裡走得比較慢/);
    for (const place of ['/Users/', '秘密', home.h.home]) assert.ok(!prompt.includes(place), place);
  }
  assert.deepEqual(kept(home), [], '開課後跟著課程走');
}));

contract('T12 附有文字的 PDF 開課：備課與第二回合都收到 PDF 裡的文字', () => withHome({}, async (home) => {
  const m = added(await add(home, 'light.pdf', pdf(['Snell law of refraction', 'Critical angle explained'])));
  assert.deepEqual([m.kind, m.images], ['text', 0]);
  const { json: { id } } = await open(home, [m.id]);
  await home.whenStatus(id, 'ready');
  assert.equal((await answer(home, id)).status, 200);
  await home.whenStatus(id, 'ready');
  for (const { prompt } of [home.teacher.of('plan')[0], home.teacher.of('turn')[1]]) {
    assert.match(prompt, /（第 1 頁）\nSnell law of refraction/);
    assert.match(prompt, /（第 2 頁）\nCritical angle explained/);
  }
}));

contract('T13 附圖片與掃描的 PDF、來源看得懂圖：老師收到圖片，也知道哪一張是哪一份', () => withHome({}, async (home) => {
  sees(home, ['claude']);
  const picture = added(await add(home, '題目.png', png()));
  const scan = added(await add(home, 'scan.pdf', pdf(['This page has text', null, null])));
  assert.deepEqual([picture.images, scan.images, scan.kind], [1, 2, 'images']);
  const { json: { id } } = await open(home, [picture.id, scan.id]);
  await home.whenStatus(id, 'ready');
  for (const step of ['plan', 'turn']) {
    const call = home.teacher.of(step)[0];
    assert.equal(call.images.length, 3);
    assert.deepEqual(Buffer.from(call.images[0].data, 'base64'), png());
    assert.match(call.prompt, /〈教材：題目\.png〉\n（圖片附在這則訊息後面，第 1 張）/);
    assert.match(call.prompt, /This page has text[\s\S]*第 2 頁是掃描的[\s\S]*（圖片附在這則訊息後面，第 2 到 3 張）/);
  }
}));

contract('T13b 副檔名跟內容不合的圖片：照真正的格式交給老師', () => withHome({}, async (home) => {
  sees(home, ['claude']);
  const canvas = createCanvas(30, 30);
  const m = added(await add(home, '照片.png', canvas.toBuffer('image/jpeg')));
  const { json: { id } } = await open(home, [m.id]);
  await home.whenStatus(id, 'ready');
  assert.equal(home.teacher.of('turn')[0].images[0].media_type, 'image/jpeg');
}));

contract('T14 附圖片或掃描的 PDF、來源看不懂圖：附上時說明哪一份讀不到，檔案不留；換了老師才看不懂的，開課時說明，課程沒有建立', () => withModel({}, async (home, service) => {
  sees(home, ['claude']);
  const m = added(await add(home, '題目.png', png()));
  const mine = await addModel(home, service);
  await home.api('PUT', '/api/teachers/default', { id: mine.id });
  for (const [name, data] of [['照片.png', png()], ['scan.pdf', pdf([null])]]) {
    const res = await add(home, name, data);
    assert.equal(res.status, 400, res.text);
    assert.equal(res.json.error.code, 'unreadable_by_teacher');
    assert.deepEqual(res.json.error.items.map((i) => [i.name, i.reason]), [[name, 'image']]);
  }
  assert.deepEqual(kept(home), [m.id]);
  const res = await open(home, [m.id]);
  assert.deepEqual([res.status, res.json.error.code], [400, 'unreadable_by_teacher']);
  assert.deepEqual(res.json.error.items.map((i) => [i.id, i.name, i.reason]), [[m.id, '題目.png', 'image']]);
  assert.deepEqual(await lessons(home), []);
  await home.api('PUT', '/api/teachers/default', { id: 'claude' });
  assert.equal((await open(home, [m.id])).status, 201, '換回來就能用同一份開課');
}));

contract('T15 太大、不支援、加密、壞掉、空的檔案：附上時就說原因，檔案不留；帶路徑的請求不收', () => withHome({}, async (home) => {
  const good = added(await add(home, '好的.txt', '內容'));
  for (const [name, data, code] of [
    ['大.txt', Buffer.alloc(20 * 1024 * 1024 + 1, 'a'), 'too_big'],
    ['更大.txt', Buffer.alloc(45 * 1024 * 1024, 'a'), 'too_big'],
    ['報告.docx', 'x', 'unsupported'],
    ['鎖.pdf', encryptedPdf(), 'encrypted'],
    ['壞.pdf', '%PDF-1.4 壞掉了', 'broken'],
    ['壞.png', '這不是圖片', 'broken'],
    ['空.txt', ' \n', 'empty_file'],
  ]) {
    const res = await add(home, name, data);
    assert.deepEqual([res.status, res.json?.error.code], [400, code], `${name}：${res.text}`);
    assert.ok(res.json.error.message);
  }
  assert.equal((await addUrl(home, 'file:///etc/hosts')).json.error.code, 'bad_url');
  assert.equal((await home.api('POST', '/api/materials', { kind: 'file', name: 'a.txt', path: '/etc/hosts' })).json.error.code, 'invalid');
  assert.deepEqual(kept(home), [good.id]);
}));

contract('T16 教材合計超過 15 萬字或 20 張圖：說明超過上限，課程沒有建立，教材都還在', () => withHome({}, async (home) => {
  sees(home, ['claude']);
  const single = await add(home, '太長.txt', '字'.repeat(150_001));
  assert.deepEqual([single.status, single.json.error.code], [400, 'over_limit']);
  const texts = [added(await add(home, '上.txt', '字'.repeat(80_000))), added(await add(home, '下.txt', '字'.repeat(70_001)))];
  const pictures = [added(await add(home, 'a.pdf', pdf(Array(20).fill(null)))), added(await add(home, 'b.png', png()))];
  for (const [list, said] of [[texts, /「下\.txt」後合計 150001 字/], [pictures, /「b\.png」後合計 21 張圖/]]) {
    const res = await open(home, list.map((m) => m.id));
    assert.deepEqual([res.status, res.json.error.code], [400, 'over_limit']);
    assert.match(res.json.error.message, said);
  }
  assert.deepEqual(await lessons(home), []);
  assert.equal(kept(home).length, 4);
}));

contract('T17 附網址：能上網查的來源收到網址；不能查的來源說明讀不到，課程沒有建立', () => withModel({}, async (home, service) => {
  const url = 'https://example.com/light';
  const m = added(await addUrl(home, url));
  const { json: { id } } = await open(home, [m.id]);
  await home.whenStatus(id, 'ready');
  assert.match(home.teacher.of('plan')[0].prompt, /〈教材：https:\/\/example\.com\/light〉/);
  const before = added(await addUrl(home, url));
  const mine = await addModel(home, service);
  await home.api('PUT', '/api/teachers/default', { id: mine.id });
  for (const res of [await addUrl(home, url), await open(home, [before.id])]) {
    assert.deepEqual([res.status, res.json.error.code], [400, 'unreadable_by_teacher']);
    assert.deepEqual(res.json.error.items.map((i) => [i.name, i.reason]), [[url, 'url']]);
  }
  assert.equal((await lessons(home)).length, 1);
}));

contract('T18 只附教材、沒打主題：課名是第一份教材的名稱', () => withHome({}, async (home) => {
  const list = [added(await add(home, '光學講義.txt', '光')), added(await add(home, '第二份.txt', '影'))];
  const { json: { id } } = await open(home, list.map((m) => m.id), ' ');
  assert.equal((await home.lesson(id)).title, '光學講義.txt');
}));

contract('T97 附了教材但沒開課：移除時立刻刪除；放太久也刪除，之後才開課會說是哪一份', () => withHome({ times: 'material=2500' }, async (home) => {
  const removed = added(await add(home, '不要了.txt', '內容'));
  assert.equal((await home.api('DELETE', `/api/materials/${removed.id}`)).status, 204);
  assert.deepEqual(kept(home), []);
  assert.equal((await home.api('DELETE', `/api/materials/${removed.id}`)).status, 404);
  assert.equal((await home.api('DELETE', '/api/materials/..%2Flessons')).status, 404);
  const old = added(await add(home, '舊的.txt', '內容'));
  await until(() => !kept(home).length, '過期的刪掉');
  const fresh = added(await add(home, '新的.txt', '內容'));
  const res = await open(home, [old.id, fresh.id]);
  assert.deepEqual([res.status, res.json.error.code], [400, 'material_gone']);
  assert.deepEqual(res.json.error.items.map((i) => i.id), [old.id]);
  assert.deepEqual(await lessons(home), []);
  assert.deepEqual(kept(home), [fresh.id]);
}));

contract('T97b 同一份教材在兩個分頁同時開課：只開成一堂', () => withHome({}, async (home) => {
  const m = added(await add(home, '講義.txt', '內容'));
  const results = await Promise.all([open(home, [m.id]), open(home, [m.id])]);
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 400]);
  assert.equal((await lessons(home)).length, 1);
}));

contract('T102 教材超過來源能收的長度：開課前說明是哪一份；放得下的，上課中縮短較舊的紀錄後照常完成', () => withModel({}, async (home, service) => {
  const mine = await addModel(home, service, { maxChars: 30_000 });
  await home.api('PUT', '/api/teachers/default', { id: mine.id });
  const big = added(await add(home, '長文.txt', '長'.repeat(12_000)));
  // 字數抓在上限附近：老師規則變長時，這份可能放不下，要再調小（大的那份仍要放不下）
  const small = added(await add(home, '短文.txt', '短'.repeat(3000)));
  const res = await open(home, [small.id, big.id]);
  assert.deepEqual([res.status, res.json.error.code], [400, 'too_long']);
  assert.deepEqual(res.json.error.items.map((i) => i.name), ['長文.txt']);
  assert.deepEqual(await lessons(home), []);

  const { json: { id } } = await open(home, [small.id]);
  await home.whenStatus(id, 'ready');
  const ask = async (text) => {
    assert.equal((await home.api('POST', `/api/lessons/${id}/events`, { kind: 'ask', type: 'chat', text })).status, 200);
    return home.whenStatus(id, 'ready');
  };
  for (const n of ['一', '二', '三']) await ask(`第${n}問${'問'.repeat(1500)}`);
  await ask('最後一問');
  const last = service.requests.at(-1);
  assert.match(last, /紀錄太長，最前面 \d 個回合省略了/);
  assert.match(last, /短短短/);
  assert.match(last, /最後一問/);

  // 單獨一段話就放不下的不收，課不會卡在寫不出來的回合
  const long = await home.api('POST', `/api/lessons/${id}/events`, { kind: 'ask', type: 'chat', text: '問'.repeat(8000) });
  assert.deepEqual([long.status, long.json.error.code], [400, 'too_long']);
  assert.equal((await home.lesson(id)).status, 'ready');
  await ask('短的');
}));

/** 上到第一回合寫完的課。 */
async function ready(home, more) {
  const id = await home.start('光', more);
  await home.whenStatus(id, 'ready');
  return id;
}

/** 換新課要用的老師。 */
const useDefault = async (home, id) => assert.equal((await home.api('PUT', '/api/teachers/default', { id })).status, 200);
/** 替一家模型 API 加一個來源；不會真的連出去。 */
const addOfficial = async (home, provider) => (await home.api('POST', '/api/teachers', { kind: 'api', name: provider, model: 'test', api: { provider, baseUrl: '', key: 'sk-test' } })).json;

contract('U1 每一種來源打不打得開網址：Claude Code、Codex、Anthropic、Google 收；Antigravity、OpenAI、OpenRouter、相容服務、自己填的指令不收', () => withModel({ agents: ['claude', 'codex', 'agy'] }, async (home, service) => {
  const command = path.join(home.teacher.dir, 'mine');
  fs.writeFileSync(command, COMMAND_TEACHER, { mode: 0o755 });
  const mine = (await home.api('POST', '/api/teachers', { kind: 'command', name: '自己填的', command: { file: command, args: [], folders: [] } })).json;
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

contract('U3 先附網址再換成 Antigravity 才開課：說明是哪一份，課程沒有建立', () => withHome({ agents: ['claude', 'agy'] }, async (home) => {
  const [url, text] = [added(await addUrl(home, 'https://example.com/light')), added(await add(home, '光學.txt', '光走直線'))];
  await useDefault(home, 'agy');
  const res = await open(home, [url.id, text.id]);
  assert.deepEqual([res.status, res.json.error.code], [400, 'unreadable_by_teacher']);
  assert.deepEqual(res.json.error.items.map((i) => [i.name, i.reason]), [['https://example.com/light', 'url']]);
  assert.deepEqual(await lessons(home), []);
  assert.equal((await open(home, [text.id])).status, 201, '其他教材還在');
}));

contract('U4、U5 有網址教材的課中途換成 Antigravity：先說明讀不到哪一份，確認才換；老師知道能搜尋但打不開網址，查證標示不變', () => withHome({
  agents: ['claude', 'agy'],
  teacher: { plan(call) { call.event({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't', name: 'WebFetch', input: { url: 'https://redis.io/docs/' } }] } }); call.event({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't', content: '' }] } }); call.say(VALID_BLUEPRINT); } },
}, async (home) => {
  const { json: { id } } = await open(home, [added(await addUrl(home, 'https://example.com/light')).id]);
  assert.equal((await home.whenStatus(id, 'ready')).verified, 'verified');
  const change = (more = {}) => home.api('PATCH', `/api/lessons/${id}`, { teacher: { sourceId: 'agy' }, ...more });
  const asks = await change();
  assert.deepEqual([asks.status, asks.json.error.code, asks.json.error.items.map((i) => [i.name, i.reason])], [409, 'confirm', [['https://example.com/light', 'url']]]);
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
    assert.deepEqual(home.teacher.of('revise_plan').map((c) => asked(c).match(/example\.com\/\w/g)), [['example.com/a'], ['example.com/b']]);
    const last = home.teacher.of('turn').at(-1);
    assert.match(last.prompt, /途中匯入的內容/);
    for (const name of ['example.com/a', 'example.com/b', '途中.txt']) assert.ok(home.teacher.of('turn').some((c) => asked(c).includes(name)), `回應了 ${name}`);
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
  home.teacher.handlers.turn = (call) => call.commands([...plainTurn(1).slice(0, 2), { do: 'ask', about: 'write', task: '寫出算式', options: ['寫不出來'] }]);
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
