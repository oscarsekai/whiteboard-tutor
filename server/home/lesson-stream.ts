// 上課頁的推送：接上一堂課，有新的就送，直到分頁關掉。
import type { Context } from 'hono';
import { streamSSE } from 'hono/streaming';
import type { Classroom } from '../classroom/index.ts';
import { openStream } from '../http/stream.ts';
import type { Update } from '../../shared/lesson.ts';

export async function streamLesson(c: Context, classroom: Classroom, id: string): Promise<Response> {
  // 斷線重連時瀏覽器會帶上最後收到的那一條
  const from = Number(c.req.header('last-event-id') ?? c.req.query('from') ?? 0) || 0;
  const waiting: Update[] = [];
  let wake: () => void = () => {};
  // 開始推送之前先把課讀好：不存在、存檔壞掉時才回得了錯誤，不然瀏覽器會當成斷線一直重連
  const stop = await classroom.subscribe(id, from, (u) => {
    waiting.push(u);
    wake();
  });
  return streamSSE(c, async (response) => {
    let open = true;
    response.onAbort(() => {
      open = false;
      wake();
    });
    const stream = openStream((text) => response.write(text));
    try {
      while (open) {
        const u = waiting.shift();
        if (u) await stream.send({ data: u, ...(u.type === 'command' ? { id: u.index } : {}) });
        else await new Promise<void>((r) => (wake = r));
      }
    } finally {
      stream.close();
      stop();
    }
  });
}
