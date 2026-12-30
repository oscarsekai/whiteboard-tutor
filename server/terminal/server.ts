// 終端機上課的白板 server：開起來、登記、收尾。
// 檔案是唯一正本：server 輪詢課程的檔案，把新的推給白板頁。
import http from 'node:http';
import { isErrno } from '../files/index.ts';
import { pidAlive } from '../files/process.ts';
import { LessonError } from '../library/errors.ts';
import { readCommands, readEvents } from '../library/store.ts';
import { registeredServer, registerServer, unregisterServer } from '../library/terminal.ts';
import { terminalWrite } from '../library/writes.ts';
import { terminalReview } from '../review/review.ts';
import { openFeed } from './feed.ts';
import { listen } from './listen.ts';
import { lessonRoutes } from './routes.ts';

const DEFAULT_PORT = 4317;
const POLL_MS = 80;
const PING_MS = 15_000;

/** 用預設的 port；被占用就由系統挑。指定的 port 被占用就丟錯。 */
async function openPort(servers: [http.Server, http.Server], port: number | undefined): Promise<number> {
  try {
    return await listen(servers, port ?? DEFAULT_PORT);
  } catch (e) {
    if (!isErrno(e, 'EADDRINUSE')) throw e;
    if (port !== undefined) throw new LessonError(`port ${port} 已被占用`);
    return listen(servers, 0);
  }
}

/** `serve`：收到 SIGINT／SIGTERM 時先把已寫入的指令推完、等還在生的插圖、匯出複習包，再結束。 */
export async function serve(dir: string, { port }: { port?: number } = {}): Promise<{ url: string }> {
  const existing = registeredServer(dir);
  if (existing && existing.pid !== process.pid && pidAlive(existing.pid)) {
    throw new LessonError(`這堂課已經有 server 在跑（pid ${existing.pid}，port ${existing.port}）`);
  }
  // 紀錄讀不懂的課現在就說，不要等白板頁打開了才停掉
  readEvents(dir);
  readCommands(dir);
  const feed = openFeed(dir);
  const answer = lessonRoutes(dir, feed);
  const servers: [http.Server, http.Server] = [http.createServer(answer), http.createServer(answer)];
  const closeAll = (): void => {
    for (const s of servers) {
      s.close();
      s.closeAllConnections();
    }
  };

  const actual = await openPort(servers, port);
  try {
    await registerServer(dir, actual);
  } catch (e) {
    closeAll();
    throw e;
  }
  const timers = [setInterval(feed.poll, POLL_MS), setInterval(feed.ping, PING_MS)];

  let stopping = false;
  const shutdown = async (): Promise<void> => {
    if (stopping) return;
    stopping = true;
    let failed = false;
    timers.forEach((t) => clearInterval(t));
    try {
      await feed.finish();
      await terminalWrite(dir, () => terminalReview(dir)).catch((e) => {
        // 網頁接手或再繼續上的課，複習包歸網頁管，留著上一次的
        if (!(e instanceof LessonError && e.status === 409)) throw e;
      });
    } catch (e) {
      // 收尾出錯仍要拿掉登記並結束；用非 0 結束碼讓呼叫端知道複習包可能沒產出
      failed = true;
      process.stderr.write(`收尾時出錯：${e instanceof Error ? e.stack : e}\n`);
    } finally {
      unregisterServer(dir);
      closeAll();
      process.exit(failed ? 1 : 0);
    }
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  return { url: `http://localhost:${actual}/` };
}
