// key 與指令參數不會出現在別的地方。T42。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { COMMAND_TEACHER } from '../fake-teacher.mjs';
import { until } from '../helpers.mjs';
import { contract, fakeComputer, withHome } from '../home-helpers.mjs';
import { reason, rejecting } from './teacher-helpers.mjs';

/** 一個資料夾底下全部檔案的內容（檔名也算）。 */
const everything = (dir, skip = []) =>
  fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && !skip.includes(e.name))
    .map((e) => `${e.name}\n${fs.readFileSync(path.join(e.parentPath, e.name), 'latin1')}`)
    .join('\n');

contract('T42 老師來源資料、錯誤訊息、紀錄檔、課程資料夾、複習包：都沒有 key 與指令參數；設定檔只有本人可讀寫', async () => {
  const service = await rejecting();
  const pc = fakeComputer();
  const KEY = 'sk-very-secret-key-123';
  const ARG = 'arg-secret-456';
  const BEARER = 'bearer-secret-789';
  // 好好上課的程式，跟一啟動就把參數印在錯誤訊息裡的程式
  const good = pc.plant('bin/good.sh', COMMAND_TEACHER.replace(/for file in[\s\S]*?done\n/, ''));
  const noisy = pc.plant(
    'bin/noisy.sh',
    '#!/bin/sh\ncat >/dev/null\necho "unknown option: $*" >&2\n'
      + 'echo "token ${1#*=} ${3##* } rejected" >&2\necho url-password-000 >&2\nexit 2\n',
  );
  for (const f of [good, noisy]) fs.chmodSync(f, 0o755);
  const urls = Object.fromEntries(['ANTHROPIC', 'OPENAI', 'GOOGLE', 'OPENROUTER'].map((p) => [`WHITEBOARD_TUTOR_${p}_URL`, service.url]));
  try {
    const env = { ...urls, ANTHROPIC_BASE_URL: 'http://127.0.0.1:9', OPENAI_BASE_URL: 'http://127.0.0.1:9' };
    await withHome({ h: pc.h, agents: [], env }, async (home) => {
      const texts = [];
      const send = async (...a) => {
        const res = await home.api(...a);
        texts.push(res.text);
        return res.json;
      };
      const args = [`--token=${ARG}`, ARG, `Authorization: Bearer ${BEARER}`, 'https://me:url-password-000@example.test'];
      const command = (name, file) => send('POST', '/api/teachers', { kind: 'command', name, command: { file, args, folders: [] } });
      const mine = await command('好的', good);
      const bad = await command('壞的', noisy);
      const failed = (await send('POST', `/api/teachers/${bad.id}/test`, {})).check;
      assert.equal(reason(failed, 'start').ok, false);
      assert.match(reason(failed, 'start').detail, /unknown option/, '看得到程式最後的訊息');

      for (const provider of ['anthropic', 'openai', 'google', 'openrouter']) {
        service.seen.length = 0;
        const effort = provider === 'openrouter' ? '' : 'high';
        const input = { kind: 'api', name: provider, model: 'm-9', effort, api: { provider, baseUrl: '', key: KEY } };
        const api = await send('POST', '/api/teachers', input);
        assert.equal(api.api.hasKey, true);
        const record = (await send('POST', `/api/teachers/${api.id}/test`, {})).check;
        assert.equal(reason(record, 'start').code, 'login', provider);
        assert.ok(service.seen.length > 0 && service.seen.every((s) => (
          s.headers.includes(KEY) && `${s.url}${s.body}`.includes('m-9'))), `${provider}：key 與模型真的送過去`);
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
      const places = { 回應: texts.join('\n'), 紀錄: home.run.output(), 資料夾: everything(pc.root, ['teachers.json']) };
      for (const [where, text] of Object.entries(places)) {
        assert.ok(!text.includes(KEY), `${where}沒有 key`);
        for (const secret of [ARG, BEARER, 'url-password-000']) assert.ok(!text.includes(secret), `${where}沒有參數 ${secret}`);
      }
    });
  } finally {
    await service.close();
  }
});
