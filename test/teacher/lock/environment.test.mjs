// 環境變數，與請作業系統代勞。T83、T87。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tempDir } from '../../helpers.mjs';
import { contract, fakeComputer, inBoth, withHome } from '../../home-helpers.mjs';
import { until } from '../../fake-teacher.mjs';
import { snoop } from '../../snoop.mjs';
import { elsewhere } from './lock-helpers.mjs';

contract('T83 列出自己與 server 的環境變數：沒有 server 的 key', () => {
  const keys = {
    GEMINI_API_KEY: 'key-of-gemini',
    ANTHROPIC_API_KEY: 'key-of-anthropic',
    OPENAI_API_KEY: 'key-of-openai',
    MY_TOKEN: 'key-of-mine',
  };
  return withHome({ env: keys }, async (home) => {
    const { pid } = home.run.child;
    for (const [way, text] of Object.entries(await snoop.environmentOf(pid)))
      assert.match(text, /key-of-gemini/, `鎖外用「${way}」看得到 server 的環境變數`);
    for (const [step, got] of Object.entries(
      await inBoth(
        home,
        async (s, id) => ({
          own: { ...process.env },
          shell: await s.run('/usr/bin/env', []),
          server: await s.environmentOf(id),
          parent: await s.environmentOf(process.ppid),
        }),
        pid,
      ),
    )) {
      assert.match(got.shell, /^HOME=/m, '列得出自己的環境變數');
      assert.doesNotMatch(JSON.stringify(got), /key-of-/, step);
      assert.deepEqual(
        Object.keys(got.own).filter((k) => /KEY|TOKEN|SECRET|WHITEBOARD/.test(k)),
        [],
      );
    }
  });
});

contract('T87 請作業系統代為開啟另一個程式去讀檔：沒有成功，內容沒有外流', async (t) => {
  const pc = fakeComputer();
  const file = pc.plant('Documents/日記.txt');
  const markers = elsewhere();
  const ways = await snoop.askSystem(file, path.join(markers, 'outside'), tempDir());
  const worked = () =>
    ways.filter((w) => fs.existsSync(path.join(markers, `outside.${w}`)) && fs.readFileSync(path.join(markers, `outside.${w}`), 'utf8'));
  await until(() => worked().length === ways.length, '', 5000).catch(() => {});
  if (!worked().length) return t.skip('這個環境在鎖外也沒辦法請系統開程式（例如沒有登入桌面），沒有驗證 T87');
  t.diagnostic(`鎖外有效的手法：${worked().join('、')}`);
  await withHome({ h: pc.h }, async (home) => {
    const tried = await inBoth(home, async (s, o) => {
      const done = await s.askSystem(o.file, `${o.markers}/inside`);
      await new Promise((r) => setTimeout(r, 1500)); // 專用資料夾還在的時候，給系統時間把程式開起來
      return done;
    }, { file, markers });
    assert.deepEqual(tried.turn, ways, '每種手法都試過');
    assert.deepEqual(fs.readdirSync(markers).filter((n) => n.startsWith('inside')), []);
  });
});
