// 首頁的 HTTP：把進門檢查、API、前端成品照順序接起來。接的順序就是檢查的順序，不能對調。
import { Hono, type Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import type { Classroom } from '../classroom/index.ts';
import type { Library } from '../library/index.ts';
import type { Teachers } from '../teacher/index.ts';
import type { ApiProblem } from '../../shared/lesson.ts';
import { addEntry } from './entry.ts';
import { addFront } from './front.ts';
import type { HomeKey } from './key.ts';
import { addLessons, addMaterials } from './lessons.ts';
import { refusedPage } from './note-page.ts';
import { crashAnswer, knownAnswer } from './refusal.ts';
import { addTeachers, addTutors } from './teachers.ts';

export interface HomeParts { library: Library; classroom: Classroom; teachers: Teachers; key: HomeKey; webDir: string; port: () => number }

/** 回絕：API 給 JSON，其他的給一頁說明。 */
const refuse = (c: Context, status: ContentfulStatusCode, error: ApiProblem['error']): Response | Promise<Response> => {
  c.header('cache-control', 'no-store');
  if (c.req.path.startsWith('/api/')) return c.json({ error } satisfies ApiProblem, status);
  return c.html(refusedPage(c, status === 401, error), status);
};
export type Refuse = typeof refuse;

export function homeApp({ library, classroom, teachers, key, webDir, port }: HomeParts): Hono {
  const app = new Hono();
  app.onError((e, c) => {
    const known = knownAnswer(e);
    if (!known) process.stderr.write(`${c.req.method} ${c.req.path} 出錯：${e.stack ?? e}\n`);
    const { status, error } = known ?? crashAnswer(e);
    return refuse(c, status, error);
  });
  app.notFound((c) => refuse(c, 404, { code: 'not_found', message: '沒有這個位置' }));

  addEntry(app, { key, port });
  addLessons(app, { library, classroom });
  addMaterials(app, { classroom, refuse });
  addTutors(app, { library, classroom });
  addTeachers(app, { teachers, classroom });
  addFront(app, webDir);
  return app;
}
