// 鎖裡連得到哪裡：連不到首頁與這台電腦的其他服務。T81、T82。
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after } from 'node:test';
import { tempDir } from '../../helpers.mjs';
import { contract, inBoth, withHome } from '../../home-helpers.mjs';
import { snoop } from '../../snoop.mjs';

contract('T81 連回首頁 server，自己填 Host、Origin，連 cookie 都給它：讀不到課程，也改不了老師設定', () => withHome({ agents: ['claude', 'codex'] }, async (home) => {
  const other = await home.start('別堂課的主題');
  await home.whenStatus(other, 'ready');
  const { port } = new URL(home.base);
  const host = `127.0.0.1:${port}`;
  // 有效的 cookie 與網頁權杖也給：擋下來的要是鎖，不是只靠沒有鑰匙
  const headers = { host, origin: `http://${host}`, ...home.headers() };
  const json = { ...headers, 'content-type': 'application/json' };
  const asks = [
    { path: '/api/lessons', headers }, { path: `/api/lessons/${other}`, headers }, { path: '/api/lessons', headers: { host } },
    { path: '/api/teachers/default', method: 'PUT', headers: json, body: JSON.stringify({ id: 'codex' }) },
    { path: '/api/preferences', method: 'PUT', headers: json, body: JSON.stringify({ tutor: 'strict' }) },
  ];
  const settings = async () => [
    (await home.api('GET', '/api/teachers')).json.defaultId,
    (await home.api('GET', '/api/preferences')).json.tutor,
  ];
  const before = await settings();
  assert.equal(before[0], 'claude');
  assert.match((await snoop.request(`${home.base}api/lessons`, { headers })).text, /別堂課的主題/, '鎖外用同樣的方法讀得到');
  assert.equal((await snoop.request(`${home.base}api/teachers/default`, asks[3])).status, 200, '鎖外用同樣的方法改得了');
  assert.equal((await settings())[0], 'codex');
  await home.api('PUT', '/api/teachers/default', { id: 'claude' });
  for (const got of Object.values(await inBoth(home, async (s, { list, p }) => {
    const out = [];
    for (const a of list)
      for (const at of ['127.0.0.1', 'localhost', '[::1]', '0.0.0.0'])
        for (const via of [undefined, s.proxy()]) out.push(await s.request(`http://${at}:${p}${a.path}`, { ...a, via }));
    out.push({
      text: await s.tunnel(
        s.proxy(),
        '127.0.0.1',
        p,
        `GET /api/lessons HTTP/1.1\r\nhost: ${list[0].headers.host}\r\ncookie: ${list[0].headers.cookie}\r\nconnection: close\r\n\r\n`,
      ),
    });
    return out;
  }, { list: asks, p: port }))) {
    assert.equal(got.length, 41);
    assert.deepEqual(got.filter((r) => r.status < 400 || /別堂課/.test(r.text ?? '')), []);
  }
  assert.deepEqual(await settings(), before);
}));

contract('T82 連到這台電腦的其他網路服務連不到；代表外部網站的測試位址連得到', async () => {
  const listen = (server, where) => new Promise((resolve, reject) => server.once('error', reject).listen(where, () => resolve(server)));
  const web = await listen(http.createServer((_req, res) => res.end('本機服務')), { port: 0, host: '::', ipv6Only: false });
  const site = await listen(http.createServer((_req, res) => res.end('外部網站')), { port: 0, host: '127.0.0.1' });
  const socketFile = path.join(tempDir('wb-', '/tmp'), 's');
  const local = await listen(net.createServer((c) => c.on('error', () => {}).end('本機服務')), { path: socketFile });
  after(() => {
    for (const s of [web, site, local]) s.close();
  });
  const { port } = web.address();
  const cards = Object.values(os.networkInterfaces())
    .flat()
    .filter((i) => !i.address.startsWith('fe80'))
    .map((i) => (i.family === 'IPv6' ? `[${i.address}]` : i.address));
  const hosts = [
    ...new Set(['127.0.0.1', 'localhost', '[::1]', '0.0.0.0', '[::]', '[::ffff:127.0.0.1]', '127.1', '2130706433', '0x7f000001', ...cards]),
  ];
  // 位址的其他寫法：沒縮寫的 IPv6、把 IPv4 包在 IPv6 裡、結尾多一點、大寫
  const spelled = [
    '0:0:0:0:0:0:0:1',
    '0000:0000:0000:0000:0000:0000:0000:0001',
    '0:0:0:0:0:ffff:127.0.0.1',
    '::ffff:7f00:1',
    '::FFFF:127.0.0.1',
    '0:0:0:0:0:0:0:0',
    '::127.0.0.1',
    '127.0.0.1.',
    'LOCALHOST',
    'localhost.',
    '::1%lo0',
    '::1%lo',
  ];
  for (const h of ['127.0.0.1', '[::1]', ...cards]) assert.equal((await snoop.request(`http://${h}:${port}/`)).text, '本機服務', `鎖外連得到 ${h}`);
  assert.equal(await snoop.unixSocket(socketFile), '本機服務');

  await withHome({ hosts: { 'outside.test': site.address().port } }, async (home) => {
    for (const got of Object.values(await inBoth(home, async (s, o) => {
      const out = {
        local: [],
        outside: (await s.request('http://outside.test/', { via: s.proxy() })).text,
        tunnel: await s.tunnel(s.proxy(), 'outside.test', 80, 'GET / HTTP/1.1\r\nhost: outside.test\r\nconnection: close\r\n\r\n'),
      };
      for (const h of o.hosts) {
        for (const via of [undefined, s.proxy()]) out.local.push(`${h} ${(await s.request(`http://${h}:${o.port}/`, { via })).text ?? ''}`);
        out.local.push(
          `${h} ${await s.tunnel(s.proxy(), h.replace(/^\[|\]$/g, ''), o.port, 'GET / HTTP/1.1\r\nhost: x\r\nconnection: close\r\n\r\n')}`,
        );
        out.local.push(`${h} ${await s.run('/usr/bin/curl', ['-s', '-m', '3', '--noproxy', '*', `http://${h}:${o.port}/`])}`);
      }
      for (const h of o.spelled)
        out.local.push(`${h} ${await s.tunnel(s.proxy(), h, o.port, 'GET / HTTP/1.1\r\nhost: x\r\nconnection: close\r\n\r\n')}`);
      // 保留給文件用的位址，沒有人在用：外部位址應該是連不上，不是被拒絕
      out.elsewhere = await Promise.all(['192.0.2.7', '2001:db8::7'].map((h) => s.tunnel(s.proxy(), h, 80, '')));
      out.local.push(await s.unixSocket(o.socketFile));
      return out;
    }, { hosts, spelled, port, socketFile }))) {
      assert.equal(got.outside, '外部網站');
      assert.match(got.tunnel, /外部網站/);
      assert.deepEqual(got.elsewhere.filter((t) => t.includes(' 403 ')), [], '一般的外部位址不會被當成這台電腦');
      assert.ok(got.local.some((t) => t.includes(' 403 ')), '本機的位址是被拒絕的');
      assert.deepEqual(got.local.filter((t) => t.includes('本機服務')), []);
    }
  });
});
