// serve 說明插圖用哪一種、material 事件不能從 POST /event 寫入。
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeHome, newLesson, events, sleep } from '../helpers.mjs';
import { startServer, postEvent } from '../server-helpers.mjs';

/** 等 serve 印出第二行。 */
async function secondLine(s) {
  for (let i = 0; i < 100 && s.stdout().split('\n').filter(Boolean).length < 2; i++) await sleep(20);
  return s.stdout().split('\n').filter(Boolean);
}

test('T73 serve：第一行 ready http://localhost:…；有 key 時第二行 illustration gemini、沒有 key 時 illustration svg', async () => {
  for (const [key, expected] of [[null, 'illustration svg'], ['test-key-for-serve', 'illustration gemini']]) {
    const h = makeHome();
    if (key) h.env.GEMINI_API_KEY = key;
    const dir = newLesson(h, 'serve');
    const s = await startServer(h, dir);
    try {
      const lines = await secondLine(s);
      assert.match(lines[0], /^ready http:\/\/localhost:\d+\/$/);
      assert.equal(lines[1], expected);
      assert.ok(!s.stdout().includes('test-key'), 'stdout 不含 key');
    } finally {
      await s.stop();
    }
  }
});

test('T74 POST /event 帶 type: "material" → 400 拒收、不寫事件', async () => {
  const h = makeHome();
  const dir = newLesson(h, 'serve');
  const s = await startServer(h, dir);
  try {
    const before = events(dir).length;
    const r = await postEvent(s.url,
      { name: 'learner_said', type: 'material', text: '', material: { kind: 'url', url: 'https://example.com/a' } });
    assert.equal(r.status, 400);
    assert.match(r.json.error, /material/);
    assert.equal(events(dir).length, before);
  } finally {
    await s.stop();
  }
});
