import os from 'node:os';
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { makeHome, newLesson, events, choices, write, say, sendTurn, sleep, waitInBackground, VALID_BLUEPRINT } from './helpers.mjs';
import { DEFAULT_PORT, startServer, openStream, request, postEvent, occupy, withDefaultPort } from './server-helpers.mjs';
import { browser, closeBrowser } from './browser.mjs';

after(closeBrowser);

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

test('T10 serve 印 ready、寫 server.json、GET / 回白板頁', async () => {
  await withServer(async ({ dir, s }) => {
    const info = JSON.parse(fs.readFileSync(path.join(dir, 'server.json'), 'utf8'));
    assert.equal(info.port, s.port);
    assert.equal(info.pid, s.child.pid);
    assert.ok(info.startedAt);
    const page = await request(s.url);
    assert.equal(page.status, 200);
    assert.match(page.headers['content-type'], /text\/html/);
    assert.match(page.text, /<!DOCTYPE html>/i);
  });
});

test('T10 沒指定 port 時用 4317', () => withDefaultPort(async () => {
  const free = await occupy(DEFAULT_PORT);
  assert.ok(free, '測試以外的程式占著 4317，沒辦法驗：先關掉它（例如開著的白板家教）再跑');
  await free();
  await withServer(async ({ s }) => assert.equal(s.port, DEFAULT_PORT), { defaultPort: true });
}));

/** 這台電腦能不能用 IPv6 的本機位址。 */
const hasV6 = () => Object.values(os.networkInterfaces()).flat().some((i) => i.address === '::1');

test('T54 印出 localhost 網址；兩種本機位址都打得開，只聽本機；瀏覽器不會帶首頁的 cookie', async () => {
  await withServer(async ({ dir, s }) => {
    assert.match(s.stdout(), /^ready http:\/\/localhost:\d+\/\n/);
    for (const host of ['localhost', '127.0.0.1', ...(hasV6() ? ['[::1]'] : [])]) {
      const page = await request(`http://${host}:${s.port}/`);
      assert.equal(page.status, 200, host);
      assert.match(page.text, /<!DOCTYPE html>/i, host);
    }
    const outside = Object.values(os.networkInterfaces()).flat().find((i) => i.family === 'IPv4' && !i.internal);
    if (outside) await assert.rejects(request(`http://${outside.address}:${s.port}/`), /ECONNREFUSED|EHOSTUNREACH|ETIMEDOUT/);
    const context = await (await browser()).newContext();
    try {
      // 首頁在 127.0.0.1，它的 cookie 不分 port，只看主機名
      await context.addCookies([{ name: 'home', value: 'secret', url: 'http://127.0.0.1/' }]);
      const page = await context.newPage();
      const opened = await page.goto(s.url);
      assert.equal(opened.status(), 200);
      assert.equal((await opened.request().allHeaders()).cookie, undefined);
      await page.waitForSelector('.wb-dock');
      assert.ok(fs.existsSync(path.join(dir, 'server.json')));
    } finally {
      await context.close();
    }
  });
});

test('別的網站送來的請求、換了網域名稱的請求都被擋，事件沒有多；這一頁自己送的照收', async () => {
  await withServer(async ({ h, dir, s }) => {
    sendTurn(h, dir, firstTurn);
    const file = path.join(dir, 'events.jsonl');
    const before = fs.readFileSync(file, 'utf8');
    const tutor = JSON.parse(fs.readFileSync(path.join(dir, 'lesson.json'), 'utf8')).tutor;
    const host = `localhost:${s.port}`;
    const wrong = [
      { host: `evil.example:${s.port}` }, { host: `evil.example:${s.port}`, origin: `http://evil.example:${s.port}` }, { host: 'localhost' }, { host: 'localhost:1' }, { host: `localhost.evil.example:${s.port}` },
      { host, origin: 'https://evil.example' }, { host, origin: 'null' }, { host, origin: 'http://localhost:1' }, { host, origin: `https://${host}` }, { host, origin: `http://127.0.0.1:${s.port}` },
    ];
    const said = { name: 'learner_said', type: 'chat', text: '別人說的', forTurn: 1 };
    const posts = [['event', JSON.stringify(said)], ['tutor', '{"tutor":"gossip"}'], ['material/file?name=a.txt&text=x&forTurn=1', '別人的檔案'], ['material/url', '{"url":"https://example.com/","forTurn":1}']];
    for (const headers of wrong) {
      for (const target of ['', 'lesson', 'stream', 'frame', 'nope']) {
        const res = await request(new URL(target, s.url), { headers });
        assert.equal(res.status, 403, `GET /${target} ${JSON.stringify(headers)}`);
        assert.doesNotMatch(res.text, /Redis/);
      }
      for (const [target, raw] of posts) assert.equal((await request(new URL(target, s.url), { method: 'POST', raw, headers })).status, 403, `POST /${target} ${JSON.stringify(headers)}`);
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
    for (const mine of [`localhost:${s.port}`, `127.0.0.1:${s.port}`, `[::1]:${s.port}`]) assert.equal((await request(new URL('lesson', s.url), { headers: { host: mine, origin: `http://${mine}` } })).status, 200, mine);
    assert.equal((await request(new URL('event', s.url), { method: 'POST', body: said, headers: { origin: `http://${host}` } })).status, 200);
    assert.equal(events(dir).at(-1).text, '別人說的');
  });
});

test('網址解不開的請求回 400，server 不會當掉，之後的請求照常', async () => {
  await withServer(async ({ s }) => {
    for (const target of ['//', '///', 'http://[']) {
      const status = await new Promise((resolve, reject) => {
        http.get({ host: '127.0.0.1', port: s.port, path: target, headers: { host: `localhost:${s.port}` } }, (res) => resolve(res.resume().statusCode)).on('error', reject);
      });
      assert.equal(status, 400, target);
      assert.equal((await request(new URL('lesson', s.url))).status, 200, `${target} 之後`);
    }
    assert.equal(s.child.exitCode, null);
  });
});

test('T54 IPv6 那邊的 port 被別的程式占用：整個換一個 port，不會連到別的程式', async (t) => {
  if (!hasV6()) return t.skip('這台電腦不能用 IPv6');
  await withDefaultPort(async () => {
    const release = await occupy(DEFAULT_PORT, '::1'); // 已經有別的程式占著時是 null，一樣算被占用
    try {
      await withServer(async ({ h, s }) => {
        assert.notEqual(s.port, DEFAULT_PORT);
        assert.equal((await request(`http://[::1]:${s.port}/`)).status, 200);
        const other = newLesson(h, 'other');
        const busy = await occupy(0, '::1');
        try {
          await assert.rejects(startServer(h, other, ['--port', String(busy.port)]), (e) => e.code === 1 && /已被占用/.test(e.stderr));
        } finally {
          await busy();
        }
      }, { defaultPort: true });
    } finally {
      await release?.();
    }
  });
});

test('T54 這台電腦不能用 IPv6 時只聽 IPv4，照樣開得起來', async () => {
  const h = makeHome();
  const dir = newLesson(h, 'v4');
  // 讓子程序聽 ::1 時得到系統在沒有 IPv6 的電腦上回的錯誤
  const noV6 = `import net from 'node:net';
    const listen = net.Server.prototype.listen;
    net.Server.prototype.listen = function (o, ...rest) {
      if (o?.host !== '::1') return listen.call(this, o, ...rest);
      process.nextTick(() => this.emit('error', Object.assign(new Error('no v6'), { code: 'EADDRNOTAVAIL' })));
      return this;
    };`;
  h.env.NODE_OPTIONS = `--import=data:text/javascript,${encodeURIComponent(noV6)}`;
  const s = await startServer(h, dir);
  try {
    assert.match(s.stdout(), /^ready http:\/\/localhost:\d+\//);
    assert.equal((await request(`http://127.0.0.1:${s.port}/`)).status, 200);
    await assert.rejects(request(`http://[::1]:${s.port}/`));
  } finally {
    assert.equal((await s.stop()).code, 0);
  }
});

test('T10 4317 被占用時自動換；指定 --port 被占用、同資料夾重複 serve 都非 0', () => withDefaultPort(async () => {
  const release = await occupy(DEFAULT_PORT);
  try {
    await withServer(async ({ h, dir, s }) => {
      assert.notEqual(s.port, DEFAULT_PORT);
      await assert.rejects(startServer(h, dir), (e) => e.code !== 0);
      const other = newLesson(h, 'other');
      await assert.rejects(startServer(h, other, ['--port', String(s.port)]), (e) => e.code !== 0);
    }, { defaultPort: true });
  } finally {
    await release?.();
  }
}));

test('T11 連線時重播、replay_done，之後即時推送 command、student、ended', async () => {
  await withServer(async ({ h, dir, s }) => {
    sendTurn(h, dir, firstTurn);
    const st = openStream(s.url);
    const first = await st.until(4);
    assert.deepEqual(first.map((m) => m.event), ['replay', 'replay', 'replay', 'replay_done']);
    assert.equal(first[0].data.do, 'note');
    assert.equal(first[2].data.n, 2);
    assert.deepEqual(first[3].data, { latestTurn: 1, answered: false, ended: false, finalDone: false });
    sendTurn(h, dir, [say('第二回合'), choices()]);
    const t0 = Date.now();
    const afterTurn = await st.until(6);
    assert.ok(Date.now() - t0 < 1000);
    assert.deepEqual(afterTurn.slice(4).map((m) => [m.event, m.data.turn, m.data.n]), [['command', 2, 0], ['command', 2, 1]]);
    h.run(['say', dir, '聽不懂']);
    const [, , , , , , student] = await st.until(7);
    assert.equal(student.event, 'student');
    assert.equal(student.data.text, '聽不懂');
    assert.equal(student.data.type, 'terminal');
    h.run(['end', dir]);
    const ended = (await st.until(8))[7];
    assert.equal(ended.event, 'ended');
    assert.equal(ended.data.name, 'lesson_ended');
    st.close();
  });
});

test('replay_done 的 answered、ended、finalDone', async () => {
  await withServer(async ({ h, dir, s }) => {
    const empty = openStream(s.url);
    assert.deepEqual((await empty.until(1))[0], { event: 'replay_done', data: { latestTurn: 0, answered: false, ended: false, finalDone: false } });
    empty.close();
    sendTurn(h, dir, firstTurn);
    h.run(['say', dir, '下一步']);
    const a = openStream(s.url);
    assert.deepEqual((await a.until(4))[3].data, { latestTurn: 1, answered: true, ended: false, finalDone: false });
    a.close();
    h.run(['end', dir]);
    sendTurn(h, dir, [say('收尾')], { final: true });
    const b = openStream(s.url);
    assert.deepEqual((await b.until(5))[4].data, { latestTurn: 2, answered: false, ended: true, finalDone: true });
    b.close();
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
      ...[undefined, { board: 'redis_arch', id: 'intro' }, { board: 'redis_arch', excerpt: '開場' }, { id: 'intro', excerpt: '開場' }, { board: 'redis_arch', id: 'intro', excerpt: ' ' }, { board: 'redis_arch', id: 'intro', excerpt: 5 }, { board: 'redis_arch', id: 'intro', excerpt: '開場', kind: 'note' }]
        .map((target) => ({ name: 'learner_said', type: 'item', text: '舉個例子', target })),
      { name: 'learner_said', type: 'quick', text: '再說一次' },
      { name: 'learner_said', type: 'choice', text: '出題', about: 'next', forTurn: 1, optionIndex: 3 },
      { name: 'learner_said', type: 'choice', text: '出題', about: 'quiz', forTurn: 1, optionIndex: 0 },
    ];
    for (const body of bad) assert.equal((await postEvent(s.url, body)).status, 400, JSON.stringify(body));
    assert.equal((await postEvent(s.url, undefined, '{not json')).status, 400);
    assert.equal(fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8'), before);
    const choice = await postEvent(s.url, { name: 'learner_said', type: 'choice', text: '出題', about: 'next', forTurn: 1, optionIndex: 2, clientId: 'c-1' });
    assert.equal(choice.status, 200);
    assert.equal(events(dir).at(-1).clientId, 'c-1');
    const item = await postEvent(s.url, { name: 'learner_said', type: 'item', text: '舉個例子', target: { board: 'redis_arch', id: 'intro', excerpt: '開場' } });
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

for (const signal of ['SIGTERM', 'SIGINT']) {
  test(`T19 ${signal}：產生 review.html、刪 server.json、不寫 lesson_ended`, async () => {
    const h = makeHome();
    const dir = newLesson(h, 'sig');
    sendTurn(h, dir, firstTurn);
    const s = await startServer(h, dir);
    fs.writeFileSync(path.join(dir, 'review.html'), 'old');
    s.child.kill(signal);
    await s.exited;
    assert.notEqual(fs.readFileSync(path.join(dir, 'review.html'), 'utf8'), 'old');
    assert.ok(!fs.existsSync(path.join(dir, 'server.json')));
    assert.ok(!events(dir).some((e) => e.name === 'lesson_ended'));
  });
}

test('T19 stop 停掉 server；沒有 server 時 stop 也結束碼 0', async () => {
  const h = makeHome();
  const dir = newLesson(h, 'stop');
  const s = await startServer(h, dir);
  const r = h.run(['stop', dir]);
  assert.equal(r.status, 0, r.stderr);
  const exit = await Promise.race([s.exited, sleep(1000).then(() => null)]);
  assert.ok(exit, 'stop 回來時 server 已經結束');
  assert.ok(fs.existsSync(path.join(dir, 'review.html')));
  assert.ok(!fs.existsSync(path.join(dir, 'server.json')));
  assert.equal(h.run(['stop', dir]).status, 0);
});

test('T20 serve 結束後再 serve，/stream 依序重播之前全部指令', async () => {
  const h = makeHome();
  const dir = newLesson(h, 'again');
  const s1 = await startServer(h, dir);
  sendTurn(h, dir, firstTurn);
  sendTurn(h, dir, [say('第二回合'), choices()]);
  await s1.stop();
  const s2 = await startServer(h, dir);
  try {
    const st = openStream(s2.url);
    const msgs = await st.until(6);
    assert.deepEqual(msgs.map((m) => m.event), ['replay', 'replay', 'replay', 'replay', 'replay', 'replay_done']);
    assert.deepEqual(msgs.slice(0, 5).map((m) => `${m.data.turn}:${m.data.n}`), ['1:0', '1:1', '1:2', '2:0', '2:1']);
    st.close();
  } finally {
    await s2.stop();
  }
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
