import type { Teachers, Trouble } from '../teacher/index.ts';
import type { LessonTeacher } from '../../shared/lesson.ts';

const NO_SOURCE: Trouble = { code: 'none', reason: '還沒有可以用的老師來源' };

/** 這位老師現在為什麼不能用；能用時 null。 */
export async function troubleWith(
  teachers: Pick<Teachers, 'problem'>, teacher: LessonTeacher | null | undefined,
): Promise<Trouble | null> {
  return teacher ? teachers.problem(teacher) : NO_SOURCE;
}
