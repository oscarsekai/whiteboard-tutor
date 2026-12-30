// 開 port：只聽本機。
import type http from 'node:http';
import { isErrno } from '../files/index.ts';

function listenOn(server: http.Server, port: number, host: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const onError = (e: Error): void => {
      server.off('listening', onOk);
      reject(e);
    };
    const onOk = (): void => {
      server.off('error', onError);
      const address = server.address();
      if (address === null || typeof address === 'string') reject(new Error('沒有拿到 port'));
      else resolve(address.port);
    };
    server.once('error', onError);
    server.once('listening', onOk);
    server.listen({ port, host, ipv6Only: true });
  });
}

/** `localhost` 可能對到 IPv4 或 IPv6，兩邊都要打得開；這台電腦不能用 IPv6 時只聽 IPv4。wanted 是 0 時由系統挑。回傳 port。 */
export async function listen([v4, v6]: [http.Server, http.Server], wanted: number): Promise<number> {
  for (let tries = 0; ; tries++) {
    const port = await listenOn(v4, wanted, '127.0.0.1');
    try {
      await listenOn(v6, port, '::1');
      return port;
    } catch (e) {
      if (!isErrno(e, 'EADDRINUSE')) return port;
      // 另一邊被別的程式占用：瀏覽器可能連到那個程式，整個換一個 port
      await new Promise((r) => v4.close(r));
      if (wanted !== 0 || tries >= 20) throw e;
    }
  }
}
