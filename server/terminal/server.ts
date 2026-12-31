// 終端機上課的白板 server：開起來、登記、收尾。
// 檔案是唯一正本：server 輪詢課程的檔案，把新的推給白板頁。
import http from 'node:http';
import { isErrno } from '../files/index.ts';
import { LessonError } from '../library/errors.ts';
import { readPictures } from '../library/pictures.ts';
import { readCommands, readEvents } from '../library/store.ts';
import { mustNotBeServed, registerServer, unregisterServer } from '../library/terminal.ts';
import { terminalWrite } from '../library/writes.ts';
import { openReviews } from '../review/review.ts';
import type { Pages } from '../page/page.ts';
import { openFeed, type Feed } from './feed.ts';
import { listen } from './listen.ts';
import { terminalPages } from './pages.ts';
import { lessonRoutes } from './routes.ts';

const DEFAULT_PORT = 4317;
const POLL_MS = 80;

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

/** `serve`：準備網頁時就先登記，收到 SIGINT／SIGTERM 時先把已寫入的指令推完、等還在生的插圖、匯出複習包，再結束。 */
export async function serve(dir: string, { port }: { port?: number } = {}): Promise<{ url: string }> {
  mustNotBeServed(dir);
  // 紀錄讀不懂的課現在就說，不要等白板頁打開了才停掉
  readEvents(dir);
  readCommands(dir);
  readPictures(dir);
  /** 網頁準備好才答得了；port 先占住，被占用的話不必等打包就說得出來。 */
  const { promise: routes, resolve: open } = Promise.withResolvers<ReturnType<typeof lessonRoutes>>();
  const answer: http.RequestListener = async (req, res) => (await routes)(req, res);
  const servers: [http.Server, http.Server] = [http.createServer(answer), http.createServer(answer)];
  const closeAll = (): void => {
    for (const s of servers) {
      s.close();
      s.closeAllConnections();
    }
  };

  const actual = await openPort(servers, port);
  /** 被要求停了。網頁還在準備時先記著，準備好之後直接收尾，複習包照樣有。 */
  const stop = new AbortController();
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => stop.abort());
  let pages: Pages;
  let feed: Feed;
  try {
    await registerServer(dir, null);
    // 收尾做複習包也用這一份：之後程式更新、舊的成品被清掉都不影響
    pages = await terminalPages();
    await registerServer(dir, actual);
    // 登記好之後網頁才不會動這堂課；準備時它可能又寫了、畫好了插圖，所以現在才讀
    feed = openFeed(dir);
    open(lessonRoutes(dir, { feed, pages }));
  } catch (e) {
    unregisterServer(dir);
    closeAll();
    throw e;
  }
  const polling = setInterval(feed.poll, POLL_MS);

  /** 收尾後結束程序，不會返回。 */
  const shutdown = async (): Promise<void> => {
    let failed = false;
    clearInterval(polling);
    try {
      await feed.finish();
      await terminalWrite(dir, () => openReviews(pages).saveFromTerminal(dir)).catch((e) => {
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
  if (stop.signal.aborted) await shutdown();
  stop.signal.addEventListener('abort', shutdown);
  return { url: `http://localhost:${actual}/` };
}
