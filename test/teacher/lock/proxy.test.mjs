// 鎖裡的程式唯一的對外出口。
import assert from 'node:assert/strict';
import net from 'node:net';
import { test } from 'node:test';
import { isNearby, startProxy } from '../../../server/teacher/lock/proxy.ts';

test('代理不連區域網路與容器的位址，範圍外的照常', async () => {
  const proxy = await startProxy();
  try {
    const answer = (host) => new Promise((resolve, reject) => {
      const socket = net.connect(proxy.port, '127.0.0.1', () => socket.write(`CONNECT ${host}:9 HTTP/1.1\r\nhost: ${host}:9\r\n\r\n`));
      socket.once('data', (d) => {
        resolve(String(d).split(' ')[1]);
        socket.destroy();
      });
      socket.on('error', reject);
      setTimeout(() => {
        resolve('沒有被拒絕');
        socket.destroy();
      }, 2000).unref();
    });
    const near = [
      '10.0.0.1',
      '10.255.255.255',
      '172.16.0.1',
      '172.17.0.2',
      '172.31.255.255',
      '192.168.0.1',
      '192.168.255.255',
      '100.64.0.1',
      '100.127.255.255',
      'fc00::1',
      'fd12:3456::1',
      '[fd00::1]',
      '::ffff:192.168.0.1',
      '3232235521',
      '2002:c0a8:1::1',
      '64:ff9b:1::a00:1',
      '::ffff:0:192.168.0.1',
      'fec0::1',
      'feff::1',
    ];
    for (const host of near) assert.equal(await answer(host), '403', host);
  } finally {
    proxy.close();
  }
  for (const host of [
    '9.255.255.255',
    '11.0.0.1',
    '172.15.255.255',
    '172.32.0.1',
    '192.167.255.255',
    '192.169.0.1',
    '100.63.255.255',
    '100.128.0.1',
    'fbff::1',
    'fe00::1',
    '2003::1',
    '64:ff9b:2::1',
    '2001:db8::7',
    '192.0.2.7',
    '198.18.0.1',
    '198.19.255.255',
  ])
    assert.equal(isNearby(host), false, host);
});

test('代理遇到不合規定的回應或標頭：回 502 或照常轉送，不會讓首頁當掉', async () => {
  let reply = '';
  const site = net.createServer((c) => c.on('error', () => {}).once('data', () => c.end(reply)));
  await new Promise((r) => site.listen(0, '127.0.0.1', r));
  process.env.WHITEBOARD_TUTOR_TEST_HOSTS = `odd.test=127.0.0.1:${site.address().port}`;
  const proxy = await startProxy();
  try {
    // 直接寫 socket：Node 自己的用戶端送不出這種標頭
    const ask = (header = '') => new Promise((resolve, reject) => {
      const socket = net.connect(proxy.port, '127.0.0.1', () =>
        socket.write(`GET http://odd.test/ HTTP/1.1\r\nhost: odd.test\r\n${header}\r\n`),
      );
      socket.once('data', (d) => {
        resolve(String(d).split(' ')[1]);
        socket.destroy();
      });
      socket.on('error', reject);
      socket.setTimeout(3000, () => socket.destroy(new Error('沒有回應')));
    });
    for (const status of ['000', '099']) {
      reply = `HTTP/1.1 ${status} x\r\n\r\n`;
      assert.equal(await ask(), '502', status);
    }
    reply = 'HTTP/1.1 200 OK\r\nconnection: close\r\n\r\n';
    assert.equal(await ask('trailer: x\r\n'), '200');
  } finally {
    delete process.env.WHITEBOARD_TUTOR_TEST_HOSTS;
    proxy.close();
    site.close();
  }
});
