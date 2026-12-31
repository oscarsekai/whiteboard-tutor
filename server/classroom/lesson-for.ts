// 把一堂課整理成要交給老師的樣子。
import type { HomeRecord, Library, LessonFiles } from '../library/index.ts';
import { loadMaterials } from '../library/uploads.ts';
import type { LessonForTeacher, MaterialForTeacher, Teachers } from '../teacher/index.ts';
import type { Material } from '../../shared/lesson.ts';
import { daysBetween } from '../../shared/days.ts';

export type LessonFor = (f: LessonFiles, home: Pick<HomeRecord, 'teacher' | 'materials'>) => LessonForTeacher;

export const openLessonFor = (library: Library, teachers: Teachers): LessonFor => (f, { teacher, materials }) => {
  const { dir, head, blueprint, commands, events } = f;
  const seesImages = teacher ? teachers.abilities(teacher).images : false;
  return {
    title: head.title, language: head.language, input: head.input ?? null, mode: head.mode, detail: head.detail ?? null,
    daysSinceOpened: Math.max(0, daysBetween(new Date(head.createdAt), new Date())),
    tutor: head.tutor, ownTutor: library.tutors.voice(head.tutor), tone: head.tone ?? null, blueprint, commands, events,
    materials: loadMaterials(dir, materials).map((m): MaterialForTeacher =>
      (m.images && !seesImages ? { ...m, images: undefined, text: m.text || '（圖片，這位老師看不到）' } : m)),
  };
};

/** 只看長度時用等長的內容代替，不必讀檔案。 */
export const sized = (m: Material): MaterialForTeacher => ({ name: m.name, url: m.url, text: '字'.repeat(m.chars) });
