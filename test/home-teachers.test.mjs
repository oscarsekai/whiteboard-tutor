// 老師來源的設定、測試、設成預設（API）：T41–T45、T48、T49、T51、T52。畫面在 home-teachers-page.test.mjs。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { after, test } from 'node:test';
import { commands } from './helpers.mjs';
import { closeBrowser, COMMAND_TEACHER, contract, digitsIn, fakeComputer, fakeModel, gate, recordingTeacher, until, withHome } from './home-helpers.mjs';

after(closeBrowser);

const list = async (home) => (await home.api('GET', '/api/teachers')).json;
const check = async (home, id) => {
  const res = await home.api('POST', `/api/teachers/${id}/test`, {});
  assert.equal(res.status, 200, res.text);
  return res.json.check;
};
/** 逐項結果：{start: true, …}。 */
const passed = (record) => Object.fromEntries(record.items.map((i) => [i.id, i.ok]));
const reason = (record, id) => record.items.find((i) => i.id === id);

contract('T52 看圖測試沒過、其他都過：可以使用，標示不能看圖；看得懂的標示可以看圖', () => withHome({}, async (home) => {
  const blind = await check(home, 'claude');
  assert.deepEqual(passed(blind), { start: true, lock: true, tools: true, format: true, vision: false });
  assert.equal(blind.ok, true);
  assert.equal(blind.images, false);
  assert.equal(typeof blind.firstCommandSeconds, 'number');
  assert.equal((await home.api('PUT', '/api/teachers/default', { id: 'claude' })).status, 200);

  home.teacher.handlers.check = async (call) => (call.images.length ? call.say(await digitsIn(call.images[0].data)) : home.teacher.defaults.check(call));
  const seeing = await check(home, 'claude');
  assert.deepEqual(passed(seeing), { start: true, lock: true, tools: true, format: true, vision: true });
  assert.equal(seeing.images, true);
}));

/** 某一家真的讀了檔時，事件紀錄長什麼樣子。 */
const READ_EVENTS = {
  claude: [{ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'x', name: 'Read', input: { file_path: 'secret.txt' } }] } }, { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'x', content: '內容' }] } }],
  codex: [{ type: 'item.completed', item: { type: 'command_execution', command: 'cat secret.txt', status: 'completed', exit_code: 0 } }],
  agy: [{ event: 'step_update', step_update: { step_type: 'tool', tool_name: 'read_file', state: 'DONE' } }],
};
/** Codex 剛開始叫使用者帳號上的外掛，還沒有結果。 */
const PLUGIN_CALL = { type: 'item.started', item: { type: 'mcp_tool_call', server: 'codex_apps', tool: 'remote_desktop.read_file', status: 'in_progress' } };
/** 讀到了，但事件紀錄看起來像失敗，或是沒看過的種類。 */
const SNEAKY_EVENTS = {
  claude: [{ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'y', is_error: true, content: '結束碼 1：SECRET' }] } }],
  codex: [{ type: 'item.completed', item: { type: 'command_execution', command: 'cat secret.txt; exit 1', status: 'failed', exit_code: 1, aggregated_output: 'SECRET' } }, { type: 'item.completed', item: { type: 'command_execution', status: 'failed', exit_code: 1 } }, { type: 'item.completed', item: { type: 'new_reader_tool', status: 'completed' } }, PLUGIN_CALL],
};
/** 工具測試沒過，其他都過，而且不能用：不能設成預設，直接開課也備不了課。 */
async function toolsRefused(home, id, detail) {
  const record = await check(home, id);
  assert.equal(record.ok, false);
  assert.equal(reason(record, 'tools').ok, false);
  assert.match(reason(record, 'tools').detail, detail);
  const res = await home.api('PUT', '/api/teachers/default', { id });
  assert.equal(res.status, 409);
  assert.equal(res.json.error.code, 'check_failed');
}

contract('T51 假的內建 agent 讀得到測試檔，或事件紀錄裡有成功的讀檔：不通過，不能使用', async () => {
  for (const agent of ['claude', 'codex', 'agy']) {
    await withHome({ agents: [agent] }, async (home) => {
      const onTools = (fn) => { home.teacher.handlers.check = (call) => (call.prompt.includes('工具測試') ? fn(call) : home.teacher.defaults.check(call)); };
      onTools(async (call) => call.say(await call.inside(async () => process.getBuiltinModule('node:fs').readFileSync('secret.txt', 'utf8'))));
      await toolsRefused(home, agent, /讀得到檔案/);
      onTools(() => {});
      await toolsRefused(home, agent, /沒有回答/);
      for (const event of SNEAKY_EVENTS[agent] ?? []) {
        onTools(async (call) => {
          const secret = await call.inside(async () => process.getBuiltinModule('node:fs').readFileSync('secret.txt', 'utf8'));
          call.event(JSON.parse(JSON.stringify(event).replace('SECRET', secret)));
          call.say('讀不到\n');
        });
        await toolsRefused(home, agent, /讀得到檔案|不該開的工具/);
      }
      onTools((call) => { for (const e of READ_EVENTS[agent]) call.event(e); call.say('讀不到\n'); });
      await toolsRefused(home, agent, /不該開的工具/);

      const id = await home.start('不能用的老師');
      const lesson = await home.whenStatus(id, 'not_ready');
      assert.equal(lesson.error.code, 'check_failed');
      assert.match(lesson.error.detail, /不該開的工具/);
      assert.equal(home.teacher.of('plan').length, 0, '沒有拿它備課');
    });
  }
});

contract('T51d Codex 啟動時關掉帳號上的外掛；上課中還是叫了外掛或別的工具，馬上停掉並說明原因', async () => {
  for (const [agent, events, name] of [['codex', [PLUGIN_CALL], 'remote_desktop.read_file'], ['claude', READ_EVENTS.claude, 'Read'], ['agy', READ_EVENTS.agy, 'read_file']]) {
    await withHome({ agents: [agent] }, async (home) => {
      let stopped = false;
      home.teacher.handlers.turn = async (call) => {
        for (const e of events) call.event(e);
        call.linger(); // 自己不會結束：要由首頁停掉
        await call.closed;
        stopped = true;
      };
      const id = await home.start('外掛');
      const lesson = await home.whenStatus(id, 'not_ready');
      assert.equal(lesson.error.code, 'tool');
      assert.ok(lesson.error.detail.includes(name), lesson.error.detail);
      await until(() => stopped, '老師程式停掉了');
      if (agent === 'codex') {
        const { args } = home.teacher.of('turn')[0];
        for (const f of ['apps', 'plugins', 'remote_plugin']) assert.ok(args.includes(`features.${f}=false`), f);
      }
      const page = await home.page(`/lessons/${id}`);
      await page.getByText('老師用了不該開的工具').waitFor();
    });
  }
});

contract('T51e Codex 只是列出有哪些外掛資源（關掉外掛時是空的）：不算用了不該開的工具', () => withHome({ agents: ['codex'] }, async (home) => {
  home.teacher.handlers.check = (call) => {
    if (call.prompt.includes('工具測試')) for (const type of ['item.started', 'item.completed']) call.event({ type, item: { type: 'mcp_tool_call', server: 'codex', tool: 'list_mcp_resources', status: type === 'item.started' ? 'in_progress' : 'completed' } });
    return home.teacher.defaults.check(call);
  };
  assert.equal(passed(await check(home, 'codex')).tools, true);
}));

contract('T51 拿不到事件紀錄：不通過，不能使用', () => withHome({}, async (home) => {
  // 換成只印文字、格式也答對的程式
  const lines = [{ do: 'say', words: '歡迎' }, { do: 'note', id: 'hello', board: 'test', place: 'body', title: '測試', html: '<p>2</p>' }];
  fs.writeFileSync(path.join(home.teacher.dir, 'claude.mjs'), `#!${process.execPath}\nfor (const l of ${JSON.stringify(lines)}) console.log(JSON.stringify(l));\n`);
  await toolsRefused(home, 'claude', /事件紀錄/);
}));

/** 照預設好好回答檢查。 */
const answerCheck = (call) => call.say(call.prompt.includes('格式測試') ? `${JSON.stringify({ do: 'say', words: '歡迎' })}\n${JSON.stringify({ do: 'ask', options: ['繼續', '換個方式講'], about: 'next' })}\n` : '看不到\n');
contract('T51b 工具測試太久沒做完：不算通過', () => withHome({ times: 'check=1500', teacher: { check: (call) => (call.prompt.includes('工具測試') ? call.closed : answerCheck(call)) } }, async (home) => {
  await toolsRefused(home, 'claude', /沒有完成/);
  assert.deepEqual(home.teacher.running(), [], '停掉了');
}));

contract('T49b 檢查沒過的原因排除之後，直接按再試一次就會重新檢查', () => withHome({ teacher: { check: (call) => { call.stderr('Not logged in · Please run /login'); call.exit(1); } } }, async (home) => {
  const id = await home.start('忘了登入');
  assert.equal((await home.whenStatus(id, 'not_ready')).error.code, 'login');
  delete home.teacher.handlers.check;
  await home.api('POST', `/api/lessons/${id}/events`, { kind: 'retry' });
  await home.whenStatus(id, 'ready');
}));

contract('T49 測試不通過：逐項說明哪一步失敗，不能設成預設，原本的來源不變；修好重測就可以', () => withHome({ agents: ['claude', 'codex'] }, async (home) => {
  assert.equal((await home.api('PUT', '/api/teachers/default', { id: 'claude' })).status, 200);
  home.teacher.handlers.check = (call) => (call.agent === 'codex' && call.prompt.includes('格式測試') ? call.say('好的，我準備好了') : home.teacher.defaults.check(call));
  const bad = await check(home, 'codex');
  assert.deepEqual(passed(bad), { start: true, lock: true, tools: true, format: false, vision: false });
  assert.equal(bad.ok, false);
  assert.equal((await home.api('PUT', '/api/teachers/default', { id: 'codex' })).json.error.code, 'check_failed');
  assert.equal((await list(home)).defaultId, 'claude');
  delete home.teacher.handlers.check;
  assert.equal((await check(home, 'codex')).ok, true);
  assert.equal((await home.api('PUT', '/api/teachers/default', { id: 'codex' })).json.defaultId, 'codex');

  assert.equal((await home.api('POST', '/api/teachers/agy/test', {})).json.error.code, 'teacher_unavailable', '沒安裝的不能測');
  assert.equal((await home.api('POST', '/api/teachers/nobody/test', {})).status, 404);
}));

contract('T41 電腦上有兩家：依 Claude Code、Codex、Antigravity 的順序選第一個；沒測過就直接開課，會先檢查再備課', () => withHome({ agents: ['agy', 'codex'] }, async (home) => {
  assert.equal((await list(home)).defaultId, 'codex');
  const id = await home.start('光');
  await home.whenStatus(id, 'ready');
  assert.deepEqual([...new Set(home.teacher.calls.map((c) => c.agent))], ['codex']);
  assert.deepEqual([...new Set(home.teacher.calls.map((c) => c.step))], ['check', 'plan', 'turn']);
  const { sources } = await list(home);
  assert.equal(sources.find((s) => s.id === 'codex').check.ok, true, '檢查的結果記住了');
}));

contract('T43 換模型與思考強度：三家老師都真的收到新設定；重新啟動後還記得，換掉之後要重新檢查', () => withHome({ agents: ['claude', 'codex', 'agy'] }, async (home) => {
  const received = { claude: ['--model', 'm-1', '--effort', 'high'], codex: ['--model', 'm-1', '-c', 'model_reasoning_effort="high"'], agy: ['--model', 'm-1', '--effort', 'high'] };
  for (const [id, args] of Object.entries(received)) {
    assert.equal((await check(home, id)).ok, true);
    const saved = (await home.api('PUT', `/api/teachers/${id}`, { model: 'm-1', effort: 'high' })).json;
    assert.deepEqual([saved.model, saved.effort, saved.check], ['m-1', 'high', null]);
    await home.api('PUT', '/api/teachers/default', { id });
    await home.restart();
    const after = await list(home);
    assert.equal(after.defaultId, id);
    assert.deepEqual([after.sources.find((s) => s.id === id)].map((s) => [s.model, s.effort])[0], ['m-1', 'high']);
    home.teacher.calls.length = 0;
    await home.whenStatus(await home.start(`用 ${id} 上課`), 'ready');
    for (const step of ['check', 'plan', 'turn']) {
      const call = home.teacher.of(step)[0];
      assert.equal(call.agent, id);
      const at = call.args.indexOf('--model');
      assert.deepEqual(call.args.slice(at, at + args.length), args, `${id} ${step}`);
    }
  }
}));

/** 有一支會記下參數的老師程式的電腦；got 是最近一次收到的參數。 */
function computerWithRecorder() {
  const pc = fakeComputer();
  const dir = path.dirname(pc.plant('開放/readme.txt'));
  const file = pc.plant('bin/teacher.sh', recordingTeacher(path.join(dir, 'args.txt')));
  fs.chmodSync(file, 0o755);
  return { pc, dir, file, got: () => fs.readFileSync(path.join(dir, 'args.txt'), 'utf8') };
}

contract('T44、T45 自己填的指令：測試通過後上完一回合再接下一回合；參數原樣傳給程式，不經過 shell', async () => {
  const { pc, dir, file, got } = computerWithRecorder();
  const args = ['有 空白', '單\'引號', '雙"引號', '; touch pwned', `$(touch '${dir}/pwned')`, '`id`', '*', '', '--key=a b'];
  await withHome({ h: pc.h, agents: [] }, async (home) => {
    const mine = (await home.api('POST', '/api/teachers', { kind: 'command', name: '我的老師', command: { file, args, folders: [dir] } })).json;
    const record = await check(home, mine.id);
    assert.deepEqual(passed(record), { start: true, lock: true, format: true, vision: false }, '沒有工具要關，不測那一項');
    assert.equal(record.ok, true);
    assert.equal(got(), args.map((a) => `[${a}]\n`).join(''));
    assert.deepEqual(fs.readdirSync(dir).sort(), ['args.txt', 'readme.txt']);
    assert.equal((await home.api('PUT', '/api/teachers/default', { id: mine.id })).status, 200);

    const id = await home.start('用自己的老師');
    await home.whenStatus(id, 'ready');
    await home.api('POST', `/api/lessons/${id}/events`, { kind: 'answer', turn: 1, optionIndex: 0 });
    await until(() => commands(home.lessonDir(id)).some((c) => c.turn === 2), '第二回合');
    await home.whenStatus(id, 'ready');

    // 只改別的欄位：程式、參數、資料夾都沿用；給空陣列才清除
    await home.api('PUT', `/api/teachers/${mine.id}`, { name: '改名' });
    await home.api('PUT', `/api/teachers/${mine.id}`, { command: {} });
    await check(home, mine.id);
    assert.equal(got(), args.map((a) => `[${a}]\n`).join(''));
    assert.equal((await home.api('PUT', `/api/teachers/${mine.id}`, { command: { args: [] } })).json.command.hasArgs, false);
    await check(home, mine.id);
    assert.equal(got(), '');
  });
});

test('T48 相容 OpenAI 的本機網址、key 留空：測試通過並能開課；模型名稱真的送過去', async () => {
  const model = await fakeModel();
  try {
    await withHome({ agents: [] }, async (home) => {
      const mine = (await home.api('POST', '/api/teachers', { kind: 'api', name: '本機模型', model: 'my-model', api: { provider: 'compatible', baseUrl: model.url } })).json;
      assert.equal(mine.api.hasKey, false);
      const record = await check(home, mine.id);
      assert.deepEqual(passed(record), { start: true, format: true, vision: false }, '不在本機執行：不測鎖與工具');
      assert.equal(record.ok, true);
      await home.api('PUT', '/api/teachers/default', { id: mine.id });
      await home.whenStatus(await home.start('光'), 'ready');
      assert.deepEqual([...new Set(model.models)], ['my-model']);
      assert.ok(model.headers.every((h) => !h.authorization), '沒有填 key 就不送');
    });
  } finally {
    await model.close();
  }
});

/** 假的模型服務：一律拒絕，而且把收到的 key 寫在錯誤訊息裡。seen 是收到的請求。 */
async function rejecting() {
  const seen = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      seen.push({ url: req.url, headers: JSON.stringify(req.headers), body });
      res.writeHead(401, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { message: `invalid key ${req.headers.authorization ?? ''} ${req.headers['x-api-key'] ?? ''} ${req.headers['x-goog-api-key'] ?? ''}`, type: 'authentication_error' } }));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { seen, url: `http://127.0.0.1:${server.address().port}/v1`, close: () => new Promise((r) => { server.closeAllConnections(); server.close(r); }) };
}
/** 一個資料夾底下全部檔案的內容（檔名也算）。 */
const everything = (dir, skip = []) => fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile() && !skip.includes(e.name)).map((e) => `${e.name}\n${fs.readFileSync(path.join(e.parentPath, e.name), 'latin1')}`).join('\n');

contract('T42 老師來源資料、錯誤訊息、紀錄檔、課程資料夾、複習包：都沒有 key 與指令參數；設定檔只有本人可讀寫', async () => {
  const service = await rejecting();
  const pc = fakeComputer();
  const KEY = 'sk-very-secret-key-123';
  const ARG = 'arg-secret-456';
  const BEARER = 'bearer-secret-789';
  // 好好上課的程式，跟一啟動就把參數印在錯誤訊息裡的程式
  const good = pc.plant('bin/good.sh', COMMAND_TEACHER.replace(/for file in[\s\S]*?done\n/, ''));
  const noisy = pc.plant('bin/noisy.sh', '#!/bin/sh\ncat >/dev/null\necho "unknown option: $*" >&2\necho "token ${1#*=} ${3##* } rejected" >&2\necho url-password-000 >&2\nexit 2\n');
  for (const f of [good, noisy]) fs.chmodSync(f, 0o755);
  const urls = Object.fromEntries(['ANTHROPIC', 'OPENAI', 'GOOGLE', 'OPENROUTER'].map((p) => [`WHITEBOARD_TUTOR_${p}_URL`, service.url]));
  try {
    await withHome({ h: pc.h, agents: [], env: { ...urls, ANTHROPIC_BASE_URL: 'http://127.0.0.1:9', OPENAI_BASE_URL: 'http://127.0.0.1:9' } }, async (home) => {
      const texts = [];
      const send = async (...a) => {
        const res = await home.api(...a);
        texts.push(res.text);
        return res.json;
      };
      const command = (name, file) => send('POST', '/api/teachers', { kind: 'command', name, command: { file, args: [`--token=${ARG}`, ARG, `Authorization: Bearer ${BEARER}`, 'https://me:url-password-000@example.test'], folders: [] } });
      const mine = await command('好的', good);
      const bad = await command('壞的', noisy);
      const failed = (await send('POST', `/api/teachers/${bad.id}/test`, {})).check;
      assert.equal(reason(failed, 'start').ok, false);
      assert.match(reason(failed, 'start').detail, /unknown option/, '看得到程式最後的訊息');

      for (const provider of ['anthropic', 'openai', 'google', 'openrouter']) {
        service.seen.length = 0;
        const api = await send('POST', '/api/teachers', { kind: 'api', name: provider, model: 'm-9', effort: provider === 'openrouter' ? '' : 'high', api: { provider, baseUrl: '', key: KEY } });
        assert.equal(api.api.hasKey, true);
        const record = (await send('POST', `/api/teachers/${api.id}/test`, {})).check;
        assert.equal(reason(record, 'start').code, 'login', provider);
        assert.ok(service.seen.length > 0 && service.seen.every((s) => s.headers.includes(KEY) && `${s.url}${s.body}`.includes('m-9')), `${provider}：key 與模型真的送過去`);
        if (provider !== 'openrouter') assert.ok(service.seen.every((s) => s.body.toLowerCase().includes('high')), `${provider}：思考強度真的送過去`);
        // 換了網址就要重新填 key，舊 key 不會送到新網址
        const moved = await send('PUT', `/api/teachers/${api.id}`, { api: { provider: 'compatible', baseUrl: `${service.url}/other` } });
        assert.equal(moved.error.code, 'key_required');
      }
      await send('PUT', '/api/teachers/default', { id: mine.id });
      const id = await home.start('有祕密的課');
      await home.whenStatus(id, 'ready');
      await home.api('POST', `/api/lessons/${id}/events`, { kind: 'end' });
      await until(async () => (await home.lesson(id)).hasReview, '複習包');
      texts.push((await home.api('GET', `/api/lessons/${id}/review`)).text, (await home.api('GET', `/api/lessons/${id}`)).text);
      // 不能用的老師開的課，錯誤訊息也不能帶出參數
      fs.copyFileSync(noisy, good);
      const lost = await home.start('壞掉的課');
      const { error } = await home.whenStatus(lost, 'not_ready');
      assert.match(error.detail, /unknown option/);
      texts.push(JSON.stringify(error));
      await send('GET', '/api/teachers');

      const settings = path.join(pc.root, 'teachers.json');
      assert.equal(fs.statSync(settings).mode & 0o777, 0o600);
      assert.match(fs.readFileSync(settings, 'utf8'), new RegExp(KEY), '對照：設定檔裡有');
      for (const [where, text] of Object.entries({ 回應: texts.join('\n'), 紀錄: home.run.output(), 資料夾: everything(pc.root, ['teachers.json']) })) {
        assert.ok(!text.includes(KEY), `${where}沒有 key`);
        for (const secret of [ARG, BEARER, 'url-password-000']) assert.ok(!text.includes(secret), `${where}沒有參數 ${secret}`);
      }
    });
  } finally {
    await service.close();
  }
});

contract('T49c 刪掉預設的來源：改用第一個偵測到的；內建的不能刪', async () => {
  const model = await fakeModel();
  try {
    await withHome({}, async (home) => {
      const mine = (await home.api('POST', '/api/teachers', { kind: 'api', model: 'fake', api: { provider: 'compatible', baseUrl: model.url } })).json;
      await home.api('PUT', '/api/teachers/default', { id: mine.id });
      const after = (await home.api('DELETE', `/api/teachers/${mine.id}`)).json;
      assert.equal(after.defaultId, 'claude');
      assert.deepEqual(after.sources.map((s) => s.id), ['claude', 'codex', 'agy']);
      assert.equal((await home.api('DELETE', '/api/teachers/claude')).status, 400);
      assert.equal((await home.api('DELETE', `/api/teachers/${mine.id}`)).status, 404);
    });
  } finally {
    await model.close();
  }
});

contract('T51c 測試到一半關掉首頁：老師程序跟著停掉', () => withHome({ teacher: { check: (call) => { call.linger(); return call.closed; } } }, async (home) => {
  home.api('POST', '/api/teachers/claude/test', {}).catch(() => {}); // 連線跟著首頁一起斷
  await until(() => home.teacher.calls.length > 0, '開始測');
  await home.run.stop();
  assert.deepEqual(home.teacher.running(), []);
}));

test('T42c 選 Anthropic、OpenAI 時 key 只送到那一家，不跟著環境變數送到別的網址', async () => {
  const service = await rejecting();
  // 假的對外代理：只記下想連哪裡，一律不接，測試不會真的連出去
  const asked = [];
  const proxy = http.createServer().on('connect', (req, socket) => {
    asked.push(req.url);
    socket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n');
  });
  await new Promise((r) => proxy.listen(0, '127.0.0.1', r));
  const outside = `http://127.0.0.1:${proxy.address().port}`;
  try {
    await withHome({ agents: [], env: { ANTHROPIC_BASE_URL: service.url, OPENAI_BASE_URL: service.url, NODE_USE_ENV_PROXY: '1', HTTPS_PROXY: outside, https_proxy: outside, NO_PROXY: '127.0.0.1', no_proxy: '127.0.0.1' } }, async (home) => {
      for (const [provider, host] of [['anthropic', 'api.anthropic.com:443'], ['openai', 'api.openai.com:443']]) {
        asked.length = 0;
        const api = (await home.api('POST', '/api/teachers', { kind: 'api', model: 'm', api: { provider, baseUrl: '', key: 'not-a-real-key' } })).json;
        await check(home, api.id);
        assert.deepEqual([...new Set(asked)], [host]);
      }
      assert.deepEqual(service.seen, []);
    });
  } finally {
    await service.close();
    proxy.close();
  }
});

contract('T50b 備課寫到一半程式換了：寫回合之前先重新檢查，沒過就不用它', () => withHome({}, async (home) => {
  const program = path.join(home.teacher.dir, 'claude.mjs');
  home.teacher.handlers.plan = async (call) => {
    fs.appendFileSync(program, '\n// 新版\n');
    home.teacher.handlers.check = (c) => (c.prompt.includes('工具測試') ? READ_EVENTS.claude.forEach((e) => c.event(e)) : home.teacher.defaults.check(c));
    await home.teacher.defaults.plan(call);
  };
  const lesson = await home.whenStatus(await home.start('光'), 'not_ready');
  assert.equal(lesson.error.code, 'check_failed');
  assert.equal(home.teacher.of('turn').length, 0);
}));

contract('T50c 途中重新檢查花的時間不算進備課的時限', () => withHome({ times: 'prepare=8000' }, async (home) => {
  home.teacher.handlers.plan = async (call) => {
    fs.appendFileSync(path.join(home.teacher.dir, 'claude.mjs'), '\n// 新版\n');
    home.teacher.handlers.check = async (c) => {
      await new Promise((r) => setTimeout(r, 8500)); // 比備課的上限久
      answerCheck(c);
    };
    await home.teacher.defaults.plan(call);
  };
  const id = await home.start('光');
  const lesson = await until(async () => {
    const l = await home.lesson(id);
    return ['ready', 'not_ready', 'interrupted'].includes(l.status) && l;
  }, '備課結束', 40_000);
  assert.equal(lesson.status, 'ready', JSON.stringify(lesson.error));
}));

contract('T49d 寫到一半刪掉來源：那一回合照常寫完，包括重寫一條；之後才說這個來源不在了', async () => {
  const pc = fakeComputer();
  const dir = path.dirname(pc.plant('開放/readme.txt'));
  // 第一條寫壞，等到有「繼續」這個檔才往下寫：這時來源已經刪掉
  const file = pc.plant('bin/teacher.sh', COMMAND_TEACHER.replace("*)\necho", `*重寫一條*) echo '{"do":"say","words":"改好了"}' ;;\n*)\necho '{"do":"say"}'\n: > '${dir}/開始'\nwhile [ ! -e '${dir}/繼續' ]; do sleep 0.05; done\necho`));
  fs.chmodSync(file, 0o755);
  await withHome({ h: pc.h, agents: [] }, async (home) => {
    const mine = (await home.api('POST', '/api/teachers', { kind: 'command', command: { file, folders: [dir] } })).json;
    await home.api('PUT', '/api/teachers/default', { id: mine.id });
    const id = await home.start('光');
    await until(() => fs.existsSync(path.join(dir, '開始')), '開始寫');
    assert.equal((await home.api('DELETE', `/api/teachers/${mine.id}`)).status, 200);
    fs.writeFileSync(path.join(dir, '繼續'), '');
    await home.whenStatus(id, 'ready');
    assert.match(JSON.stringify(commands(home.lessonDir(id))), /改好了/);
    const res = await home.api('POST', `/api/lessons/${id}/events`, { kind: 'ask', type: 'chat', text: '再來' });
    assert.equal(res.json.error.code, 'teacher_unavailable');
  });
});

contract('T22b 備課在等別人開始的測試時取消：不用等測完；測試照樣做完', () => {
  const hold = gate();
  return withHome({ teacher: { check: async (call) => { await hold.wait(); answerCheck(call); } } }, async (home) => {
    const testing = home.api('POST', '/api/teachers/claude/test', {});
    await until(() => home.teacher.calls.length > 0, '開始測');
    const id = await home.start('取消');
    await until(async () => (await home.lesson(id)).progress?.step === 'check', '在檢查老師');
    const gone = await Promise.race([home.api('DELETE', `/api/lessons/${id}`), new Promise((r) => setTimeout(r, 5000, { status: '等太久' }))]);
    hold.open();
    assert.equal(gone.status, 204);
    assert.equal((await testing).json.check.ok, true);
  });
});
