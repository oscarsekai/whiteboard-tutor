// 測一個來源：看圖、沒通過、重測、途中停掉或程式換了。T22b、T49、T49b、T50b、T50c、T51c、T52。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { contract, withHome } from '../home-helpers.mjs';
import { digitsIn } from '../fake-teacher.mjs';
import { gate, until } from '../helpers.mjs';
import { answerCheck, check, list, passed, READ_EVENTS } from './teacher-helpers.mjs';

contract('T52 看圖測試沒過、其他都過：可以使用，標示不能看圖；看得懂的標示可以看圖', () => withHome({}, async (home) => {
  const blind = await check(home, 'claude');
  assert.deepEqual(passed(blind), { start: true, lock: true, tools: true, format: true, vision: false });
  assert.equal(blind.ok, true);
  assert.equal(blind.images, false);
  assert.equal(typeof blind.firstCommandSeconds, 'number');
  assert.equal((await home.api('PUT', '/api/teachers/default', { id: 'claude' })).status, 200);

  home.teacher.handlers.check = async (call) =>
    call.images.length ? call.say(await digitsIn(call.images[0].data)) : home.teacher.defaults.check(call);
  const seeing = await check(home, 'claude');
  assert.deepEqual(passed(seeing), { start: true, lock: true, tools: true, format: true, vision: true });
  assert.equal(seeing.images, true);
}));

contract('T49b 檢查沒過的原因排除之後，直接按再試一次就會重新檢查', () =>
  withHome(
    {
      teacher: {
        check: (call) => {
          call.stderr('Not logged in · Please run /login');
          call.exit(1);
        },
      },
    },
    async (home) => {
      const id = await home.start('忘了登入');
      assert.equal((await home.whenStatus(id, 'not_ready')).error.code, 'login');
      delete home.teacher.handlers.check;
      await home.api('POST', `/api/lessons/${id}/events`, { kind: 'retry' });
      await home.whenStatus(id, 'ready');
    },
  ),
);

contract('T49 測試不通過：逐項說明哪一步失敗，不能設成預設，原本的來源不變；修好重測就可以', () => withHome({ agents: ['claude', 'codex'] }, async (home) => {
  assert.equal((await home.api('PUT', '/api/teachers/default', { id: 'claude' })).status, 200);
  home.teacher.handlers.check = (call) =>
    call.agent === 'codex' && call.prompt.includes('格式測試') ? call.say('好的，我準備好了') : home.teacher.defaults.check(call);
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

contract('T51c 測試到一半關掉首頁：老師程序跟著停掉', () =>
  withHome(
    {
      teacher: {
        check: (call) => {
          call.linger();
          return call.closed;
        },
      },
    },
    async (home) => {
      home.api('POST', '/api/teachers/claude/test', {}).catch(() => {}); // 連線跟著首頁一起斷
      await until(() => home.teacher.calls.length > 0, '開始測');
      await home.run.stop();
      assert.deepEqual(home.teacher.running(), []);
    },
  ),
);

contract('T50b 備課寫到一半程式換了：寫回合之前先重新檢查，沒過就不用它', () => withHome({}, async (home) => {
  const program = path.join(home.teacher.dir, 'claude.mjs');
  home.teacher.handlers.plan = async (call) => {
    fs.appendFileSync(program, '\n// 新版\n');
    home.teacher.handlers.check = (c) =>
      c.prompt.includes('工具測試') ? READ_EVENTS.claude.forEach((e) => c.event(e)) : home.teacher.defaults.check(c);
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
