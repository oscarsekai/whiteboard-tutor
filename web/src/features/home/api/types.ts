import type { LessonMode } from '@shared/goals.ts';
import type { Language, LessonStatus } from '@shared/lesson.ts';

/** detail：補充問題的答案，跟 mode 要合；沒選就不給。 */
export interface NewLesson {
  topic: string;
  mode: LessonMode;
  detail?: string;
  tutor: string | null;
  materialIds: string[];
  language: Language;
}
export interface NewLessonResult { id: string; status: LessonStatus }
