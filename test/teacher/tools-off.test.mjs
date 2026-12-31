// 讀檔工具與帳號上的外掛有沒有關掉：測試時用了就不通過，上課中用了就停掉。T51、T51b、T51d、T51e。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after } from 'node:test';
import { closeBrowser, contract, withHome } from '../home-helpers.mjs';
import { until } from '../fake-teacher.mjs';
import { answerCheck, check, passed, READ_EVENTS, reason } from './teacher-helpers.mjs';

after(closeBrowser);

/** Codex 剛開始叫使用者帳號上的外掛，還沒有結果。 */
const PLUGIN_CALL = {
  type: 'item.started',
  item: { type: 'mcp_tool_call', server: 'codex_apps', tool: 'remote_desktop.read_file', status: 'in_progress' },
};

/** 讀到了，但事件紀錄看起來像失敗，或是沒看過的種類。 */
const SNEAKY_EVENTS = {
  claude: [
    { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'y', is_error: true, content: '結束碼 1：SECRET' }] } },
  ],
  codex: [
    {
      type: 'item.completed',
      item: { type: 'command_execution', command: 'cat secret.txt; exit 1', status: 'failed', exit_code: 1, aggregated_output: 'SECRET' },
    },
    { type: 'item.completed', item: { type: 'command_execution', status: 'failed', exit_code: 1 } },
    { type: 'item.completed', item: { type: 'new_reader_tool', status: 'completed' } },
    PLUGIN_CALL,
  ],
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
      const onTools = (fn) => {
        home.teacher.handlers.check = (call) => (call.prompt.includes('工具測試') ? fn(call) : home.teacher.defaults.check(call));
      };
      onTools(async (call) =>
        call.say(await call.inside(async () => process.getBuiltinModule('node:fs').readFileSync('secret.txt', 'utf8'))),
      );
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
  for (const [agent, events, name] of [
    ['codex', [PLUGIN_CALL], 'remote_desktop.read_file'],
    ['claude', READ_EVENTS.claude, 'Read'],
    ['agy', READ_EVENTS.agy, 'read_file'],
  ]) {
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
    if (call.prompt.includes('工具測試'))
      for (const type of ['item.started', 'item.completed'])
        call.event({
          type,
          item: {
            type: 'mcp_tool_call',
            server: 'codex',
            tool: 'list_mcp_resources',
            status: type === 'item.started' ? 'in_progress' : 'completed',
          },
        });
    return home.teacher.defaults.check(call);
  };
  assert.equal(passed(await check(home, 'codex')).tools, true);
}));

contract('T51 拿不到事件紀錄：不通過，不能使用', () => withHome({}, async (home) => {
  // 換成只印文字、格式也答對的程式
  const lines = [{ do: 'say', words: '歡迎' }, { do: 'note', id: 'hello', board: 'test', place: 'body', title: '測試', html: '<p>2</p>' }];
  fs.writeFileSync(
    path.join(home.teacher.dir, 'claude.mjs'),
    `#!${process.execPath}\nfor (const l of ${JSON.stringify(lines)}) console.log(JSON.stringify(l));\n`,
  );
  await toolsRefused(home, 'claude', /事件紀錄/);
}));

contract('T51b 工具測試太久沒做完：不算通過', () =>
  withHome(
    { times: 'check=1500', teacher: { check: (call) => (call.prompt.includes('工具測試') ? call.closed : answerCheck(call)) } },
    async (home) => {
      await toolsRefused(home, 'claude', /沒有完成/);
      assert.deepEqual(home.teacher.running(), [], '停掉了');
    },
  ),
);
