// 老師的網址：講話的人物（tutors）與 AI 來源（teachers）。
import type { Hono } from 'hono';
import type { Classroom } from '../classroom/index.ts';
import type { Library } from '../library/index.ts';
import { savePreferences } from '../library/preferences.ts';
import type { Teachers } from '../teacher/index.ts';
import { inputs } from '../../shared/schemas/home-requests.ts';
import { bodyOf } from './body.ts';

export function addTutors(app: Hono, { library: { tutors }, classroom }: { library: Library; classroom: Classroom }): void {
  app.get('/api/preferences', (c) => c.json(tutors.preferences()));
  app.put('/api/preferences', async (c) => {
    const change = await bodyOf(c, inputs.preferences);
    if (change.tutor !== undefined) tutors.mustExist(change.tutor);
    savePreferences(change);
    return c.json(tutors.preferences());
  });
  app.post('/api/tutors', async (c) => {
    const { formId, ...input } = await bodyOf(c, inputs.newTutor);
    const { tutor, fresh } = tutors.create(formId, input);
    return c.json(tutor, fresh ? 201 : 200);
  });
  app.post('/api/tutors/try', async (c) => {
    const { lessonId, ...voice } = await bodyOf(c, inputs.tryTutor);
    return c.json({ text: await classroom.tryVoice(voice, lessonId ?? null, c.req.raw.signal) });
  });
  app.put('/api/tutors/:id', async (c) => c.json(tutors.update(c.req.param('id'), await bodyOf(c, inputs.tutor))));
  app.delete('/api/tutors/:id', (c) => {
    tutors.remove(c.req.param('id'));
    return c.body(null, 204);
  });
}

export function addTeachers(app: Hono, { teachers, classroom }: { teachers: Teachers; classroom: Classroom }): void {
  app.use('/api/teachers/*', async (c, next) => {
    await next();
    if (c.req.method !== 'GET') classroom.teachersChanged();
  });
  app.get('/api/teachers', async (c) => c.json(await teachers.list()));
  app.post('/api/teachers', async (c) => c.json(await teachers.save(null, await bodyOf(c, inputs.teacher)), 201));
  app.put('/api/teachers/default', async (c) => {
    const { id, ...choice } = await bodyOf(c, inputs.defaultTeacher);
    await teachers.setDefault({ sourceId: id, ...choice });
    return c.json(await teachers.list());
  });
  app.post('/api/teachers/:id/test', async (c) =>
    c.json(await teachers.test(c.req.param('id'), (await bodyOf(c, inputs.teacherTest)).input)));
  app.get('/api/teachers/:id/models', async (c) => c.json({ models: await teachers.models(c.req.param('id')) }));
  app.delete('/api/teachers/:id', async (c) => {
    teachers.remove(c.req.param('id'));
    return c.json(await teachers.list());
  });
  app.put('/api/teachers/:id', async (c) => c.json(await teachers.save(c.req.param('id'), await bodyOf(c, inputs.teacher))));
}
