// 白板 server 的啟動、停止與推送：T10、T11、T19、T20、T54。
import os from 'node:os';
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { makeHome, newLesson, events, choices, write, say, sendTurn, sleep } from '../helpers.mjs';
import { DEFAULT_PORT, startServer, openStream, request, occupy, withDefaultPort } from '../server-helpers.mjs';
import { browser, closeBrowser } from '../browser.mjs';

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

test('T10 同一堂課同時開好幾個 serve：只有一個開得起來，其他說已經有了', async () => {
  const h = makeHome();
  const dir = newLesson(h, 'server');
  const tried = await Promise.allSettled([1, 2, 3].map(() => startServer(h, dir)));
  const opened = tried.filter((t) => t.status === 'fulfilled').map((t) => t.value);
  try {
    assert.equal(opened.length, 1);
    for (const t of tried) if (t.status === 'rejected') assert.match(t.reason.stderr, /這堂課已經有 server 在跑/);
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'server.json'), 'utf8')).pid, opened[0].child.pid);
  } finally {
    await Promise.all(opened.map((s) => s.stop()));
  }
});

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
    assert.deepEqual(
      (await empty.until(1))[0], { event: 'replay_done', data: { latestTurn: 0, answered: false, ended: false, finalDone: false } },
    );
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
