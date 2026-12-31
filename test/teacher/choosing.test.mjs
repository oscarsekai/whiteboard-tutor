// 用哪個來源：順序、換模型與強度、刪掉。T41、T43、T45、T49c、T49d。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { commands } from '../helpers.mjs';
import { COMMAND_TEACHER, until } from '../fake-teacher.mjs';
import { contract, fakeComputer, withHome } from '../home-helpers.mjs';
import { fakeModel } from '../fake-model.mjs';
import { check, list } from './teacher-helpers.mjs';

contract('T41 電腦上有兩家：依 Claude Code、Codex、Antigravity 的順序選第一個；沒測過就直接開課，會先檢查再備課', () =>
  withHome({ agents: ['agy', 'codex'] }, async (home) => {
    assert.equal((await list(home)).defaultId, 'codex');
    const id = await home.start('光');
    await home.whenStatus(id, 'ready');
    assert.deepEqual([...new Set(home.teacher.calls.map((c) => c.agent))], ['codex']);
    assert.deepEqual([...new Set(home.teacher.calls.map((c) => c.step))], ['check', 'plan', 'turn']);
    const { sources } = await list(home);
    assert.equal(sources.find((s) => s.id === 'codex').check.ok, true, '檢查的結果記住了');
  }),
);

contract('T45 三家都裝了、還沒選過：順序是 Claude Code、Codex、Antigravity，用第一個', () => withHome({ agents: ['agy', 'codex', 'claude'] }, async (home) => {
  const { sources, defaultId } = await list(home);
  assert.deepEqual([sources.map((s) => s.name), defaultId], [['Claude Code', 'Codex', 'Antigravity'], 'claude']);
}));

contract('T43 換模型與思考強度：三家老師都真的收到新設定；重新啟動後還記得，換掉之後要重新檢查', () => withHome({ agents: ['claude', 'codex', 'agy'] }, async (home) => {
  const received = {
    claude: ['--model', 'm-1', '--effort', 'high'],
    codex: ['--model', 'm-1', '-c', 'model_reasoning_effort="high"'],
    agy: ['--model', 'm-1', '--effort', 'high'],
  };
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

contract('T49c 刪掉預設的來源：改用第一個偵測到的；內建的不能刪', async () => {
  const model = await fakeModel();
  try {
    await withHome({}, async (home) => {
      const mine = (
        await home.api('POST', '/api/teachers', { kind: 'api', model: 'fake', api: { provider: 'compatible', baseUrl: model.url } })
      ).json;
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

contract('T49d 寫到一半刪掉來源：那一回合照常寫完，包括重寫一條；之後才說這個來源不在了', async () => {
  const pc = fakeComputer();
  const dir = path.dirname(pc.plant('開放/readme.txt'));
  // 第一條寫壞，等到有「繼續」這個檔才往下寫：這時來源已經刪掉
  const file = pc.plant(
    'bin/teacher.sh',
    COMMAND_TEACHER.replace(
      '*)\necho',
      `*重寫一條*) echo '{"do":"say","words":"改好了"}' ;;\n*)\necho '{"do":"say"}'\n`
        + `: > '${dir}/開始'\nwhile [ ! -e '${dir}/繼續' ]; do sleep 0.05; done\necho`,
    ),
  );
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
