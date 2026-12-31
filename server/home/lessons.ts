// 課程與教材的網址。上課的事都轉給上課流程。
import type { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { Classroom } from '../classroom/index.ts';
import { fileReply, pictureReply } from '../http/files.ts';
import type { Library } from '../library/index.ts';
import { MATERIAL_PROBLEMS } from '../../shared/materials.ts';
import { MATERIAL_MAX_BYTES } from '../../shared/rules.ts';
import { inputs } from '../../shared/schemas/home-requests.ts';
import { shortTitle } from '../../shared/title.ts';
import type { Refuse } from './app.ts';
import { bodyOf } from './body.ts';
import { streamLesson } from './lesson-stream.ts';
import { checked, Refusal } from './refusal.ts';

/** 附教材的請求最大多少：檔案轉成 base64 多三分之一，再留一倍，稍微超過的才說得出是檔案太大。 */
const UPLOAD_MAX_BYTES = MATERIAL_MAX_BYTES * 2.7;
const percent = (x: string): string => `%${x.charCodeAt(0).toString(16).toUpperCase()}`;

export function addLessons(app: Hono, { library, classroom }: { library: Library; classroom: Classroom }): void {
  app.get('/api/lessons', (c) => c.json(library.list({ query: c.req.query('q') ?? '', trash: c.req.query('trash') === '1' })));
  app.post('/api/lessons', async (c) => {
    const input = await bodyOf(c, inputs.newLesson);
    if (input.tutor !== null) library.tutors.mustExist(input.tutor);
    const id = await classroom.start(input);
    return c.json({ id, status: library.read(id).status }, 201);
  });
  app.get('/api/lessons/:id', async (c) => {
    const id = c.req.param('id');
    return c.json({ lesson: await classroom.view(id), blueprint: classroom.blueprint(id) });
  });
  app.patch('/api/lessons/:id', async (c) => {
    const id = c.req.param('id');
    const change = await bodyOf(c, inputs.lesson);
    if ('title' in change) await classroom.rename(id, change.title);
    else if ('tutor' in change) await classroom.setTutor(id, change.tutor);
    else await classroom.setTeacher(id, change.teacher, change.confirmed);
    return c.json(await classroom.view(id));
  });
  app.post('/api/lessons/:id/takeover', async (c) => {
    const id = c.req.param('id');
    await classroom.takeover(id);
    return c.json(await classroom.view(id));
  });
  app.delete('/api/lessons/:id', async (c) => {
    await classroom.trash(c.req.param('id'));
    return c.body(null, 204);
  });
  /** 這兩支要帶清單上的刪除時間，對不上就是另一堂課。移回時名稱已經被別堂課用掉會換一個 id，照回傳的為準。 */
  app.post('/api/lessons/:id/restore', async (c) => {
    const { deletedAt } = await bodyOf(c, inputs.deleted);
    return c.json(await classroom.view(library.restore(c.req.param('id'), deletedAt)));
  });
  app.delete('/api/trash/:id', (c) => {
    library.purge(c.req.param('id'), checked(inputs.deleted, c.req.query()).deletedAt);
    return c.body(null, 204);
  });
  app.post('/api/lessons/:id/events', async (c) => {
    const { confirmed, ...event } = await bodyOf(c, inputs.event);
    return c.json({ seq: await classroom.post(c.req.param('id'), event, confirmed) });
  });
  app.put('/api/lessons/:id/seen', async (c) => {
    classroom.see(c.req.param('id'), (await bodyOf(c, inputs.seen)).seen);
    return c.body(null, 204);
  });
  app.get('/api/lessons/:id/stream', (c) => streamLesson(c, classroom, c.req.param('id')));
  app.get('/api/lessons/:id/review', async (c) => {
    const id = c.req.param('id');
    const { body, headers } = fileReply(await classroom.review(id), 'text/html; charset=utf-8', 'no-store');
    const name = encodeURIComponent(`${shortTitle(library.read(id).head.title)}.html`).replace(/['()*]/g, percent);
    return c.body(body, 200, { ...headers, 'content-disposition': `attachment; filename="review.html"; filename*=UTF-8''${name}` });
  });
  app.get('/api/lessons/:id/assets/:name', (c) => {
    const found = classroom.asset(c.req.param('id'), c.req.param('name'));
    if (!found) throw new Refusal(404, 'not_found', '沒有這張插圖');
    const { body, headers } = pictureReply(found);
    return c.body(body, 200, headers);
  });
}

export function addMaterials(app: Hono, { classroom, refuse }: { classroom: Classroom; refuse: Refuse }): void {
  const limit = bodyLimit({
    maxSize: UPLOAD_MAX_BYTES, onError: (c) => refuse(c, 400, { code: 'too_big', message: MATERIAL_PROBLEMS.too_big }),
  });
  app.post('/api/materials', limit, async (c) => {
    const { confirmed, ...input } = await bodyOf(c, inputs.material);
    const material = input.lessonId === undefined ? await classroom.attach(input, c.req.raw.signal)
      : await classroom.addMaterial(input.lessonId, input, confirmed);
    return c.json(material, 201);
  });
  /** 給 lesson 是移除那堂課的一份，沒給是還沒開課的。 */
  app.delete('/api/materials/:id', async (c) => {
    const lesson = c.req.query('lesson');
    const id = c.req.param('id');
    const removed = lesson === undefined ? classroom.detach(id) : await classroom.removeMaterial(lesson, id);
    if (!removed) throw new Refusal(404, 'not_found', '沒有這份教材');
    return c.body(null, 204);
  });
}
