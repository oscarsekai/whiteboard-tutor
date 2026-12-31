// 白板 server 收的請求：來源、事件、同時寫入。T12、T13、T17、T44。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { makeHome, newLesson, events, choices, write, say, sendTurn, sleep, waitInBackground, VALID_BLUEPRINT } from '../helpers.mjs';
import { startServer, request, postEvent } from '../server-helpers.mjs';

const firstTurn = [write('intro', '<p>開場</p>', 'redis_arch', 'Redis 架構'), say('開場'), choices(['繼續', '換例子', '出題'])];

async function withServer(fn, { extra = [], plan = true, defaultPort = false } = {}) {
  const h = makeHome();
  const dir = newLesson(h, 'server', { plan });
  const s = await startServer(h, dir, extra, { defaultPort });
  try {
    await fn({ h, dir, s });
  } finally {
    await s.stop();
  }
}

test('別的網站送來的請求、換了網域名稱的請求都被擋，事件沒有多；這一頁自己送的照收', async () => {
  await withServer(async ({ h, dir, s }) => {
    sendTurn(h, dir, firstTurn);
    const file = path.join(dir, 'events.jsonl');
    const before = fs.readFileSync(file, 'utf8');
    const tutor = JSON.parse(fs.readFileSync(path.join(dir, 'lesson.json'), 'utf8')).tutor;
    const host = `localhost:${s.port}`;
    const wrong = [
      { host: `evil.example:${s.port}` }, { host: `evil.example:${s.port}`, origin: `http://evil.example:${s.port}` },
      { host: 'localhost' }, { host: 'localhost:1' }, { host: `localhost.evil.example:${s.port}` },
      { host, origin: 'https://evil.example' }, { host, origin: 'null' }, { host, origin: 'http://localhost:1' },
      { host, origin: `https://${host}` }, { host, origin: `http://127.0.0.1:${s.port}` },
    ];
    const said = { name: 'learner_said', type: 'chat', text: '別人說的', forTurn: 1 };
    const posts = [
      ['event', JSON.stringify(said)], ['tutor', '{"tutor":"gossip"}'], ['material/file?name=a.txt&text=x&forTurn=1', '別人的檔案'],
      ['material/url', '{"url":"https://example.com/","forTurn":1}'],
    ];
    for (const headers of wrong) {
      for (const target of ['', 'lesson', 'stream', 'frame', 'nope']) {
        const res = await request(new URL(target, s.url), { headers });
        assert.equal(res.status, 403, `GET /${target} ${JSON.stringify(headers)}`);
        assert.doesNotMatch(res.text, /Redis/);
      }
      for (const [target, raw] of posts) assert.equal(
        (await request(new URL(target, s.url), { method: 'POST', raw, headers })).status, 403,
        `POST /${target} ${JSON.stringify(headers)}`,
      );
    }
    assert.equal(fs.readFileSync(file, 'utf8'), before);
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'lesson.json'), 'utf8')).tutor, tutor);
    // 還沒收到內容就回絕：只送標頭、不送完也拿得到 403
    const early = await new Promise((resolve, reject) => {
      const req = http.request(new URL('event', s.url), { method: 'POST', headers: { origin: 'null', 'content-length': 100 } }, (res) => {
        resolve(res.statusCode);
        req.destroy();
      });
      req.on('error', reject);
      req.flushHeaders();
      setTimeout(() => reject(new Error('一直在等內容')), 3000).unref();
    });
    assert.equal(early, 403);
    for (const mine of [`localhost:${s.port}`, `127.0.0.1:${s.port}`, `[::1]:${s.port}`]) assert.equal(
      (await request(new URL('lesson', s.url), { headers: { host: mine, origin: `http://${mine}` } })).status, 200, mine,
    );
    assert.equal(
      (await request(new URL('event', s.url), { method: 'POST', body: said, headers: { origin: `http://${host}` } })).status, 200,
    );
    assert.equal(events(dir).at(-1).text, '別人說的');
  });
});

test('網址解不開的請求回 400，server 不會當掉，之後的請求照常', async () => {
  await withServer(async ({ s }) => {
    for (const target of ['//', '///', 'http://[']) {
      const status = await new Promise((resolve, reject) => {
        http.get(
          { host: '127.0.0.1', port: s.port, path: target, headers: { host: `localhost:${s.port}` } },
          (res) => resolve(res.resume().statusCode),
        ).on('error', reject);
      });
      assert.equal(status, 400, target);
      assert.equal((await request(new URL('lesson', s.url))).status, 200, `${target} 之後`);
    }
    assert.equal(s.child.exitCode, null);
  });
});

test('T12 POST /event 合格寫入、不合格 400、自帶 seq 被忽略', async () => {
  await withServer(async ({ h, dir, s }) => {
    sendTurn(h, dir, firstTurn);
    const ok = await postEvent(s.url, { name: 'learner_said', type: 'chat', text: '為什麼是單執行緒？', seq: 999, turn: 7, junk: 1 });
    assert.equal(ok.status, 200);
    assert.deepEqual(ok.json, { seq: 2 });
    const ev = events(dir).at(-1);
    assert.equal(ev.seq, 2);
    assert.equal(ev.turn, 1);
    assert.equal(ev.text, '為什麼是單執行緒？');
    assert.match(ev.timestamp, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    assert.equal(ev.junk, undefined);
    const before = fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8');
    const bad = [
      { name: 'session_started' },
      { name: 'learner_said', type: 'terminal', text: 'x' },
      { name: 'learner_said', type: 'chat', text: '   ' },
      { name: 'learner_said', type: 'choice', text: '繼續', forTurn: 1, optionIndex: 0 },
      ...[
        undefined, { board: 'redis_arch', id: 'intro' }, { board: 'redis_arch', excerpt: '開場' }, { id: 'intro', excerpt: '開場' },
        { board: 'redis_arch', id: 'intro', excerpt: ' ' }, { board: 'redis_arch', id: 'intro', excerpt: 5 },
        { board: 'redis_arch', id: 'intro', excerpt: '開場', kind: 'note' },
      ]
        .map((target) => ({ name: 'learner_said', type: 'item', text: '舉個例子', target })),
      { name: 'learner_said', type: 'quick', text: '再說一次' },
      { name: 'learner_said', type: 'choice', text: '出題', about: 'next', forTurn: 1, optionIndex: 3 },
      { name: 'learner_said', type: 'choice', text: '出題', about: 'quiz', forTurn: 1, optionIndex: 0 },
    ];
    for (const body of bad) assert.equal((await postEvent(s.url, body)).status, 400, JSON.stringify(body));
    assert.equal((await postEvent(s.url, undefined, '{not json')).status, 400);
    assert.equal(fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8'), before);
    const choice = await postEvent(
      s.url, { name: 'learner_said', type: 'choice', text: '出題', about: 'next', forTurn: 1, optionIndex: 2, clientId: 'c-1' },
    );
    assert.equal(choice.status, 200);
    assert.equal(events(dir).at(-1).clientId, 'c-1');
    const item = await postEvent(
      s.url, { name: 'learner_said', type: 'item', text: '舉個例子', target: { board: 'redis_arch', id: 'intro', excerpt: '開場' } },
    );
    assert.equal(item.status, 200);
    assert.deepEqual(events(dir).at(-1).target, { board: 'redis_arch', id: 'intro', excerpt: '開場' });
  });
});

test('T13 wait 執行中 POST /event → wait 印出那筆並結束', async () => {
  await withServer(async ({ h, dir, s }) => {
    const { done } = waitInBackground(h, [dir, '--after', '1']);
    await sleep(300);
    const r = await postEvent(s.url, { name: 'learner_said', type: 'chat', text: '問' });
    const woke = await done;
    assert.equal(woke.status, 0);
    assert.deepEqual(woke.events.map((e) => [e.name, e.seq, e.text]), [['learner_said', r.json.seq, '問']]);
    assert.equal(woke.cursor, r.json.seq);
  });
});

test('T17 POST lesson_ended → wait 收到；之後一律 409', async () => {
  await withServer(async ({ h, dir, s }) => {
    const { done } = waitInBackground(h, [dir, '--after', '1']);
    await sleep(300);
    const r = await postEvent(s.url, { name: 'lesson_ended' });
    assert.equal(r.status, 200);
    const woke = await done;
    assert.equal(woke.status, 0);
    assert.equal(woke.events[0].name, 'lesson_ended');
    assert.equal((await postEvent(s.url, { name: 'learner_said', type: 'chat', text: '還有' })).status, 409);
    assert.equal((await postEvent(s.url, { name: 'lesson_ended' })).status, 409);
    assert.equal((await postEvent(s.url, undefined, '{broken')).status, 409);
    assert.equal((await postEvent(s.url, { name: 'session_started' })).status, 409);
  });
});

test('GET /lesson 回課程資料與教案', async () => {
  await withServer(async ({ h, dir, s }) => {
    const none = await request(new URL('lesson', s.url));
    assert.equal(none.json.blueprint, null);
    assert.equal(none.json.head.title, 'server');
    h.run(['plan', dir, '-'], { input: VALID_BLUEPRINT });
    const yes = await request(new URL('lesson', s.url));
    assert.equal(yes.json.blueprint, VALID_BLUEPRINT);
  }, { plan: false });
});

test('T44 20 次 POST 與 20 次 say 同時送出，seq 1–41 各一次', async () => {
  await withServer(async ({ h, dir, s }) => {
    const posts = Array.from({ length: 20 }, (_, i) => postEvent(s.url, { name: 'learner_said', type: 'chat', text: `post ${i}` }));
    const says = Array.from({ length: 20 }, (_, i) => new Promise((resolve) => {
      const c = h.start(['say', dir, `say ${i}`]);
      c.on('close', resolve);
    }));
    const results = await Promise.all(posts);
    const codes = await Promise.all(says);
    assert.ok(results.every((r) => r.status === 200), JSON.stringify(results.map((r) => r.status)));
    assert.ok(codes.every((c) => c === 0));
    const raw = fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8').split('\n').filter(Boolean);
    const seqs = raw.map((l) => JSON.parse(l).seq).sort((a, b) => a - b);
    assert.deepEqual(seqs, Array.from({ length: 41 }, (_, i) => i + 1));
  });
});

test('T44 殘留的鎖：兩個 say 同時執行都寫入成功', async () => {
  const h = makeHome();
  const dir = newLesson(h, 'stale');
  fs.writeFileSync(path.join(dir, '.lock'), JSON.stringify({ pid: 999999, at: new Date().toISOString() }));
  const run = (t) => new Promise((resolve) => h.start(['say', dir, t]).on('close', resolve));
  const codes = await Promise.all([run('甲'), run('乙')]);
  assert.deepEqual(codes, [0, 0]);
  const seqs = events(dir).map((e) => e.seq);
  assert.deepEqual(seqs, [1, 2, 3]);
});

test('拿不到鎖時 say 非 0、POST /event 回 503', async () => {
  await withServer(async ({ h, dir, s }) => {
    fs.writeFileSync(path.join(dir, '.lock'), JSON.stringify({ pid: process.pid, at: new Date().toISOString() }));
    try {
      assert.notEqual(h.run(['say', dir, '卡住']).status, 0);
      assert.equal((await postEvent(s.url, { name: 'learner_said', type: 'chat', text: '卡住' })).status, 503);
    } finally {
      fs.rmSync(path.join(dir, '.lock'));
    }
  });
});

test('POST /event 的 quick 收「不知道」', async () => {
  await withServer(async ({ h, dir, s }) => {
    sendTurn(h, dir, firstTurn);
    const r = await postEvent(s.url, { name: 'learner_said', type: 'quick', text: '不知道' });
    assert.equal(r.status, 200, r.text);
    assert.equal(events(dir).at(-1).text, '不知道');
  });
});
