// 鎖裡的程式唯一的對外出口：HTTP 代理，拒絕連到這台電腦與區域網路上的服務。
import dns from 'node:dns/promises';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';

/** 測試用：把一個假的外部網域指到本機位址，例如 `external.test=127.0.0.1:5000`。只能由啟動 server 的人設定。 */
function testHosts(): Map<string, { address: string; port: number }> {
  const out = new Map<string, { address: string; port: number }>();
  for (const item of (process.env.WHITEBOARD_TUTOR_TEST_HOSTS ?? '').split(',').filter(Boolean)) {
    const [host, target] = item.split('=');
    const [address, port] = target.split(':');
    out.set(host, { address, port: Number(port) });
  }
  return out;
}

type Family = 'ipv4' | 'ipv6';
const family = (address: string): Family => (net.isIPv4(address) ? 'ipv4' : 'ipv6');
const subnets = (kind: Family, list: [string, number][]): net.BlockList => {
  const found = new net.BlockList();
  for (const [prefix, bits] of list) found.addSubnet(prefix, bits, kind);
  return found;
};
/**
 * 照位元組比，不比文字：同一個 IPv6 位址有很多種寫法。IPv4 包在 IPv6 裡的一律當成附近的，正常的網站不會這樣給。
 * 198.18.0.0/15 不列：有的代理軟體拿它當外面網站的假位址。
 * 兩種位址分開放：放在一起時，IPv4 也會比中「包在 IPv6 裡」那一條，全部的網站都連不到。
 */
const NEARBY = {
  ipv4: subnets('ipv4', [
    ['0.0.0.0', 8], ['127.0.0.0', 8], ['169.254.0.0', 16], ['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16], ['100.64.0.0', 10],
  ]),
  ipv6: subnets('ipv6', [
    ['::', 96], ['::ffff:0:0', 96], ['64:ff9b::', 96], ['fe80::', 10], ['fc00::', 7], ['fec0::', 10], ['::ffff:0:0:0', 96],
    ['64:ff9b:1::', 48], ['2002::', 16],
  ]),
};
const withoutZone = (address: string): string => address.replace(/%.*$/, '');

/** 是不是這台電腦或區域網路：loopback、未指定位址、link-local、私有網段（家裡與公司的網路、容器、VPN），以及目前每張網卡的位址。 */
export function isNearby(address: string): boolean {
  const a = withoutZone(address);
  if (NEARBY[family(a)].check(a, family(a))) return true;
  const cards = new net.BlockList();
  const found = Object.values(os.networkInterfaces()).flatMap((list) => list ?? []);
  for (const i of found) cards.addAddress(withoutZone(i.address), family(i.address));
  return cards.check(a, family(a));
}

/** 解析後直接連那個位址，不讓第二次解析換成別的。 */
async function connectOutside(host: string, port: number, blockedHosts: string[]): Promise<net.Socket> {
  if (blockedHosts.includes(host.toLowerCase())) throw new Error('blocked');
  const test = testHosts().get(host);
  let target = test;
  if (!target) {
    const found = await dns.lookup(host.replace(/^\[|\]$/g, ''), { all: true });
    if (!found.length || found.some((f) => isNearby(f.address))) throw new Error('blocked');
    target = { address: found[0].address, port };
  }
  const { address } = target;
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host: address, port: target.port });
    socket.once('connect', () => resolve(socket));
    socket.once('error', reject);
  });
}

export interface OutsideProxy {
  port: number;
  /** Linux：鎖裡沒有網路，改從這個 socket 檔連過來。 */
  listenOn(socketPath: string, blockedHosts: string[]): Promise<() => void>;
  close(): void;
}

/** 開一個代理，只聽 127.0.0.1。連不上或被拒絕時回 502／403，不丟錯。 */
export async function startProxy(): Promise<OutsideProxy> {
  const refuse = (e: unknown) => (e instanceof Error && e.message === 'blocked' ? 403 : 502);
  const make = (blockedHosts: string[] = []) => {
    const server = http.createServer((req, res) => {
      let url: URL;
      try {
        url = new URL(req.url ?? '');
      } catch {
        res.writeHead(400).end();
        return;
      }
      if (url.protocol !== 'http:') {
        res.writeHead(400).end();
        return;
      }
      connectOutside(url.hostname, Number(url.port || 80), blockedHosts).then((socket) => {
        if (res.closed) return void socket.destroy(); // 還沒連上，裡面的程式就停掉了
        const headers: http.OutgoingHttpHeaders = { ...req.headers, host: url.host };
        delete headers['proxy-connection'];
        delete headers['proxy-authorization'];
        delete headers.trailer; // 我們不轉送結尾的標頭，留著的話 Node 會丟錯
        const out = http.request({ createConnection: () => socket, method: req.method, path: url.pathname + url.search, headers }, (r) => {
          try {
            res.writeHead(r.statusCode ?? 502, r.headers);
          } catch {
            // 對方回了 Node 不肯轉送的東西，例如狀態碼 000：在這裡沒接住會讓整個首頁當掉
            r.destroy();
            res.writeHead(502).end();
            return;
          }
          r.pipe(res);
        });
        res.on('close', () => out.destroy()); // 裡面的程式被停掉時，對外的連線也跟著關
        out.on('error', () => (res.headersSent ? res.destroy() : res.writeHead(502).end()));
        req.pipe(out);
      }, (e) => res.writeHead(refuse(e)).end());
    });
    server.on('connect', (req, client: net.Socket, head) => {
      client.on('error', () => client.destroy());
      const m = /^(.*):(\d+)$/.exec(req.url ?? '');
      if (!m) return void client.end('HTTP/1.1 400 Bad Request\r\n\r\n');
      connectOutside(m[1], Number(m[2]), blockedHosts).then((socket) => {
        if (client.destroyed) return void socket.destroy();
        socket.on('error', () => client.destroy());
        client.on('close', () => socket.destroy());
        socket.on('close', () => client.destroy());
        client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        socket.write(head);
        socket.pipe(client);
        client.pipe(socket);
      }, (e) => client.end(`HTTP/1.1 ${refuse(e)} Refused\r\n\r\n`));
    });
    return server;
  };
  const listen = (server: http.Server, where: net.ListenOptions) => new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(where, resolve);
  });
  const main = make();
  await listen(main, { host: '127.0.0.1', port: 0 });
  main.unref();
  const address = main.address();
  if (address === null || typeof address === 'string') throw new Error('代理沒有拿到 port');
  return {
    port: address.port,
    async listenOn(socketPath, blockedHosts) {
      const server = make(blockedHosts);
      await listen(server, { path: socketPath });
      server.unref();
      return () => {
        server.close();
        server.closeAllConnections();
      };
    },
    close() {
      main.close();
      main.closeAllConnections();
    },
  };
}
