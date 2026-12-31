// 背景生圖：T51、T52。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { makeHome, newLesson, choices, write, say, sendTurn, sleep, jsonl } from '../helpers.mjs';
import { startServer, openStream } from '../server-helpers.mjs';
import { fakeImageService, PNG_BASE64 } from '../fake-image.mjs';

const KEY = 'test-key-AQ.fake-0123456789';
const pic = (id = 'overview', extra = {}) => ({
  do: 'show', id, as: 'picture', describe: 'A sketch: 設計系統 in the center, linked to 設計規範 and 元件庫', caption: '設計系統連到四個地方', board: 'ds',
  ...extra,
});
const opening = () => write('title', '<h1>設計系統</h1>', 'ds', '設計系統');
const assetsJson = (dir) => {
  const f = path.join(dir, 'assets.json');
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {};
};
async function until(fn, timeout = 5000) {
  const t0 = Date.now();
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() - t0 > timeout) throw new Error('等不到');
    await sleep(30);
  }
}

async function setup({ key = KEY, delay = 0, status = 200, hold, keyFile } = {}) {
  const fake = await fakeImageService({ delay, status, hold });
  const h = makeHome();
  h.env.WHITEBOARD_TUTOR_IMAGE_ENDPOINT = fake.url;
  if (key) h.env.GEMINI_API_KEY = key;
  if (keyFile !== undefined) {
    fs.mkdirSync(path.join(h.home, '.config', 'whiteboard-tutor'), { recursive: true });
    fs.writeFileSync(path.join(h.home, '.config', 'whiteboard-tutor', 'env'), keyFile);
  }
  const dir = newLesson(h, 'design-system');
  const s = await startServer(h, dir);
  let stderr = '';
  s.child.stderr.on('data', (d) => (stderr += d));
  return { fake, h, dir, s, stderr: () => stderr, async close() { await s.stop(); await fake.close(); } };
}

test('T51 server 在背景呼叫生圖服務：帶 describe、畫風說明與 key；存 assets/<id>-t<第幾回合>.png、狀態 ready；turn 不等生圖', async () => {
  const { promise: hold, resolve: answer } = Promise.withResolvers();
  const t = await setup({ hold });
  try {
    // 圖還扣著沒給，turn 要等圖的話不會結束
    const r = t.h.run(['turn', t.dir, '-'], { input: jsonl([opening(), say('看這張圖'), pic(), choices()]) });
    assert.equal(r.status, 0, r.stderr);
    await until(() => t.fake.requests.length === 1);
    assert.equal(assetsJson(t.dir)['overview-t1'].status, 'pending', 'turn 結束時圖還沒好');
    answer();
    const st = openStream(t.s.url);
    await until(() => assetsJson(t.dir)['overview-t1']?.status === 'ready', 5000);
    assert.equal(t.fake.requests.length, 1, '只請求一次');
    const req = t.fake.requests[0];
    assert.equal(req.headers['x-goog-api-key'], KEY);
    assert.match(req.url, /gemini-nano-banana-3:generateContent$/);
    const text = JSON.stringify(req.body);
    assert.ok(text.includes(pic().describe), '含老師寫的 describe');
    assert.match(text, /watercolor/i, '含固定的畫風說明');
    assert.match(text, /16:9/);
    assert.match(text, /Traditional Chinese/);
    const file = path.join(t.dir, 'assets', 'overview-t1.png');
    assert.deepEqual(fs.readFileSync(file), Buffer.from(PNG_BASE64, 'base64'));
    const a = assetsJson(t.dir)['overview-t1'];
    assert.deepEqual(a, { id: 'overview', turn: 1, status: 'ready', file: 'overview-t1.png', mimeType: 'image/png' });
    // 白板頁收到一則狀態更新
    const msgs = await st.until(10, 1000);
    assert.ok(
      msgs.some((m) => m.event === 'asset' && m.data.key === 'overview-t1' && m.data.status === 'ready'),
      JSON.stringify(msgs.map((m) => m.event)),
    );
    st.close();
    // 圖由 server 提供給白板頁
    const res = await fetch(new URL('assets/overview-t1.png', t.s.url));
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /image\/png/);
    for (const f of ['assets.json', 'commands.jsonl', 'events.jsonl']) assert.ok(
      !fs.readFileSync(path.join(t.dir, f), 'utf8').includes(KEY), `${f} 不含 key`,
    );
  } finally {
    answer(); // 中途失敗時也要放行，不然 server 會一直等圖
    await t.close();
  }
});

test('T51 key 從 ~/.config/whiteboard-tutor/env 讀', async () => {
  const t = await setup({ key: null, keyFile: `# 生圖用\nOTHER=1\nGEMINI_API_KEY=${KEY}\n` });
  try {
    sendTurn(t.h, t.dir, [opening(), pic(), choices()]);
    await until(() => assetsJson(t.dir)['overview-t1']?.status === 'ready');
    assert.equal(t.fake.requests[0].headers['x-goog-api-key'], KEY);
  } finally {
    await t.close();
  }
});

test('T52 沒有 key → failed、stderr 有原因；server 繼續推送後面的回合', async () => {
  const t = await setup({ key: null });
  try {
    // 沒有 key 時 turn 會擋下插圖：turn 用有 key 的環境送，server 這邊照樣讀不到 key
    t.h.env.GEMINI_API_KEY = KEY;
    sendTurn(t.h, t.dir, [opening(), pic(), choices()]);
    const a = await until(() => assetsJson(t.dir)['overview-t1']?.status === 'failed' && assetsJson(t.dir)['overview-t1']);
    assert.match(a.reason, /GEMINI_API_KEY/);
    assert.equal(t.fake.requests.length, 0);
    await until(() => /overview/.test(t.stderr()));
    const st = openStream(t.s.url);
    await st.until(4);
    sendTurn(t.h, t.dir, [say('下一回合'), choices()]);
    const msgs = await st.until(20, 1500);
    assert.ok(msgs.some((m) => m.event === 'command' && m.data.turn === 2), '後面的回合照常推送');
    st.close();
  } finally {
    await t.close();
  }
});

test('T52 生圖服務回 500 → failed，原因寫進 stderr 和狀態檔、不含 key', async () => {
  const t = await setup({ status: 500 });
  try {
    sendTurn(t.h, t.dir, [opening(), pic(), choices()]);
    const a = await until(() => assetsJson(t.dir)['overview-t1']?.status === 'failed' && assetsJson(t.dir)['overview-t1']);
    assert.match(a.reason, /500/);
    await until(() => /500/.test(t.stderr()));
    assert.ok(!t.stderr().includes(KEY), 'stderr 不含 key');
    assert.ok(!fs.readFileSync(path.join(t.dir, 'assets.json'), 'utf8').includes(KEY));
    assert.equal(fs.existsSync(path.join(t.dir, 'assets', 'overview-t1.png')), false);
    // server 還活著：後面的回合照常
    sendTurn(t.h, t.dir, [say('繼續'), choices()]);
    const st = openStream(t.s.url);
    const msgs = await st.until(8, 1500);
    assert.ok(msgs.some((m) => m.event === 'replay' && m.data.turn === 2));
    st.close();
  } finally {
    await t.close();
  }
});

test('stop 時還在生的插圖：server 等它生完才匯出複習包（R8「一張最多等 60 秒」、複習包內嵌已生好的圖）', async () => {
  const t = await setup({ delay: 1500 });
  try {
    sendTurn(t.h, t.dir, [opening(), pic(), choices()]);
    await until(() => t.fake.requests.length === 1);
    // 非同步執行 stop：假服務跑在這個測試程序裡，同步等子程序會讓它回不了應
    const stop = t.h.start(['stop', t.dir]);
    const code = await new Promise((r) => stop.on('close', r));
    assert.equal(code, 0);
    assert.equal(assetsJson(t.dir)['overview-t1']?.status, 'ready');
    assert.ok(fs.readFileSync(path.join(t.dir, 'review.html'), 'utf8').includes(`data:image/png;base64,${PNG_BASE64}`), '複習包內嵌剛生好的圖');
  } finally {
    await t.close();
  }
});
