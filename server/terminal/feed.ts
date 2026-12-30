// 推給白板頁的內容：盯著課程的檔案，有新的就推；剛打開或斷線重連的先補送全部。
import type http from 'node:http';
import { hasEnded, latestTurn } from '../../shared/board/history.ts';
import type { BoardCommand, LessonEvent } from '../../shared/schemas/records.ts';
import { createIllustrator } from '../classroom/illustrate.ts';
import { followLesson } from '../library/follow.ts';

const FLUSH_WAIT_MS = 2000;
/** 事件推給白板頁時叫什麼；不在這裡的不推。 */
const PUSHED: Record<string, string> = { learner_said: 'student', lesson_ended: 'ended', tutor_changed: 'tutor' };

const sse = (res: http.ServerResponse, event: string, data: unknown) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);

export function openFeed(dir: string) {
  const commands: BoardCommand[] = [];
  const events: LessonEvent[] = [];
  const clients = new Set<http.ServerResponse>();
  const lesson = followLesson(dir);
  const illustrator = createIllustrator(dir, (key, entry) => push('asset', { key, ...entry }));
  function push(event: string, data: unknown): void {
    for (const res of clients) sse(res, event, data);
  }

  // 先推事件再推指令：同一次輪詢裡兩邊都有新行時，事件一定比回應它的指令早發生
  // （收尾回合要在 lesson_ended 之後才送得出去），頁面才不會先播收尾回合、又被下課打斷
  function poll(): void {
    for (const e of lesson.newEvents()) {
      events.push(e);
      if (Object.hasOwn(PUSHED, e.name)) push(PUSHED[e.name], e);
    }
    for (const c of lesson.newCommands()) {
      commands.push(c);
      push('command', c);
      illustrator.see(c);
    }
  }
  function replayState() {
    const latest = latestTurn(commands);
    return {
      latestTurn: latest,
      answered: latest >= 1 && events.some((e) => e.name === 'learner_said' && e.turn === latest),
      ended: hasEnded(events),
      finalDone: commands.some((c) => c.closing),
    };
  }

  return {
    /** 畫好的那張圖在哪。 */
    picture: illustrator.find,
    poll,
    ping: (): void => { for (const res of clients) res.write(': ping\n\n'); },
    /** 接上一個白板頁：補送全部，之後有新的就推，直到它斷線。 */
    connect(req: http.IncomingMessage, res: http.ServerResponse): void {
      poll();
      res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', connection: 'keep-alive' });
      res.write('retry: 1000\n\n');
      for (const c of commands) sse(res, 'replay', c);
      for (const [key, entry] of Object.entries(illustrator.assets)) sse(res, 'asset', { key, ...entry });
      sse(res, 'replay_done', replayState());
      clients.add(res);
      req.on('close', () => clients.delete(res));
    },
    /** 已寫入、還沒推出去的先推完（最多等 2 秒）再斷線，並等還在生的插圖有結果。 */
    async finish(): Promise<void> {
      poll();
      await Promise.all([...clients].map((res) => new Promise<void>((resolve) => {
        if (!res.writableNeedDrain) return resolve();
        res.once('drain', resolve);
        setTimeout(resolve, FLUSH_WAIT_MS);
      })));
      for (const res of clients) res.end();
      await illustrator.settled();
    },
  };
}
export type Feed = ReturnType<typeof openFeed>;
