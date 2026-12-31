// 模型 API：相容 OpenAI 的本機網址、key 送到哪裡、五家各能做什麼。T19、T20、T42c、T45、T48。
import assert from 'node:assert/strict';
import http from 'node:http';
import { after, test } from 'node:test';
import { closeBrowser, withHome } from '../home-helpers.mjs';
import { fakeModel } from '../fake-model.mjs';
import { openSettings } from '../model-menu.mjs';
import { check, passed, rejecting } from './teacher-helpers.mjs';

after(closeBrowser);

test('T48 相容 OpenAI 的本機網址、key 留空：測試通過並能開課；模型名稱真的送過去', async () => {
  const model = await fakeModel();
  try {
    await withHome({ agents: [] }, async (home) => {
      const mine = (
        await home.api('POST', '/api/teachers', {
          kind: 'api',
          name: '本機模型',
          model: 'my-model',
          api: { provider: 'compatible', baseUrl: model.url },
        })
      ).json;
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
    await withHome(
      {
        agents: [],
        env: {
          ANTHROPIC_BASE_URL: service.url,
          OPENAI_BASE_URL: service.url,
          NODE_USE_ENV_PROXY: '1',
          HTTPS_PROXY: outside,
          https_proxy: outside,
          NO_PROXY: '127.0.0.1',
          no_proxy: '127.0.0.1',
        },
      },
      async (home) => {
        for (const [provider, host] of [
          ['anthropic', 'api.anthropic.com:443'],
          ['openai', 'api.openai.com:443'],
        ]) {
          asked.length = 0;
          const api = (
            await home.api('POST', '/api/teachers', { kind: 'api', model: 'm', api: { provider, baseUrl: '', key: 'not-a-real-key' } })
          ).json;
          await check(home, api.id);
          assert.deepEqual([...new Set(asked)], [host]);
        }
        assert.deepEqual(service.seen, []);
      },
    );
  } finally {
    await service.close();
    proxy.close();
  }
});

test('T20 自己填網址的服務在錯誤裡吐出 key：畫面、回應、終端機都看不到', async () => {
  const service = await rejecting();
  const KEY = 'sk-very-secret-key-456';
  try {
    await withHome({ agents: [] }, async (home) => {
      const input = { kind: 'api', name: '會洩漏的', model: 'm', api: { provider: 'compatible', baseUrl: service.url, key: KEY } };
      const { id } = (await home.api('POST', '/api/teachers', input)).json;
      const tested = await home.api('POST', `/api/teachers/${id}/test`, {});
      assert.match(tested.text, /invalid key Bearer \*\*\*/, '看得到服務的說明');
      assert.ok(service.seen.every((s) => s.headers.includes(KEY)), 'key 真的送過去');
      const page = await home.page();
      const dialog = await openSettings(page);
      await dialog.getByRole('button', { name: '模型 API' }).click();
      await dialog.getByText('invalid key').first().waitFor();
      for (const text of [tested.text, await page.content(), home.run.output()]) assert.ok(!text.includes(KEY));
    });
  } finally {
    await service.close();
  }
});

/** 每一家：思考強度、最多收多少字、能不能上網查。打不打得開網址看 classroom/lesson-materials 的 U1。 */
const LEVELS = ['low', 'medium', 'high'];
const APIS = {
  anthropic: [LEVELS, 180_000, true], openai: [LEVELS, 180_000, true], google: [LEVELS, 400_000, true],
  openrouter: [[], 30_000, false], compatible: [[], 30_000, false],
};
test('T19、T45 五家 API 的順序、名稱、思考強度、長度、能不能上網查；不認得的供應商拒絕', () => withHome({ agents: [] }, async (home) => {
  const page = await home.page();
  const dialog = await openSettings(page);
  await dialog.getByRole('button', { name: '模型 API' }).click();
  const options = dialog.getByLabel('哪一家').locator('option');
  assert.deepEqual(await options.evaluateAll((all) => all.map((o) => [o.value, o.textContent])), [
    ['anthropic', 'Anthropic'], ['openai', 'OpenAI'], ['google', 'Google'], ['openrouter', 'OpenRouter'],
    ['compatible', '相容 OpenAI 的網址（含本機模型）'],
  ]);

  const add = (provider) => home.api('POST', '/api/teachers', {
    kind: 'api', model: 'm', api: { provider, baseUrl: provider === 'compatible' ? 'http://127.0.0.1:9/v1' : '', key: 'k' },
  });
  for (const [provider, expected] of Object.entries(APIS)) {
    const { json } = await add(provider);
    assert.deepEqual([json.efforts, json.usableChars, json.canSearch], expected, provider);
  }
  for (const provider of ['mistral', 'constructor', '']) {
    const refused = await add(provider);
    assert.deepEqual([refused.status, refused.json.error.code], [400, 'invalid'], provider);
  }
}));
