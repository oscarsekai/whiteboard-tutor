// 沒有檔案鎖就不能用這台電腦上的 AI。T84。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { tempDir } from '../helpers.mjs';
import { COMMAND_TEACHER } from '../fake-teacher.mjs';
import { fakeComputer, withHome } from '../home-helpers.mjs';
import { fakeModel } from '../fake-model.mjs';
import { addCommand } from './teacher-helpers.mjs';

test('T84 沒有檔案鎖工具，或系統不允許使用：本機的老師都不能選並說明原因，模型 API 照常上課', async () => {
  const refusing = path.join(tempDir(), 'lock');
  fs.writeFileSync(refusing, '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  for (const [tool, reason] of [['/不存在/的工具', /找不到/], [refusing, /不能用/]]) {
    const pc = fakeComputer();
    const program = pc.plant('Documents/teacher.sh', COMMAND_TEACHER);
    fs.chmodSync(program, 0o755);
    const model = await fakeModel();
    try {
      await withHome({ h: pc.h, agents: ['claude', 'codex', 'agy'], env: { WHITEBOARD_TUTOR_LOCK_TOOL: tool } }, async (home) => {
        const mine = (await addCommand(home, program)).json;
        const { sources, defaultId, lock: status } = (await home.api('GET', '/api/teachers')).json;
        assert.equal(defaultId, null);
        assert.equal(status.ok, false);
        assert.deepEqual(sources.map((s) => s.id), ['claude', 'codex', 'agy', mine.id]);
        for (const s of sources) {
          assert.equal(s.available, false, s.name);
          assert.match(s.reason, reason);
          const res = await home.api('PUT', '/api/teachers/default', { id: s.id });
          assert.equal(res.status, 409, `${s.name} 不能選`);
          assert.equal(res.json.error.code, 'teacher_unavailable');
          assert.match(res.json.error.message, reason);
        }
        assert.equal((await home.api('POST', '/api/lessons', { topic: '光', mode: 'topic' })).json.error.code, 'no_teacher');

        const api = (
          await home.api('POST', '/api/teachers', {
            kind: 'api',
            name: '本機模型',
            model: 'fake',
            api: { provider: 'compatible', baseUrl: model.url },
          })
        ).json;
        assert.equal(api.available, true);
        assert.equal((await home.api('PUT', '/api/teachers/default', { id: api.id })).json.defaultId, api.id);
        const id = await home.start('光');
        await home.whenStatus(id, 'ready');
        assert.ok(model.requests.length > 0);
        assert.equal(home.teacher.calls.length, 0, '本機的老師一次都沒有執行');
      });
    } finally {
      await model.close();
    }
  }
});
