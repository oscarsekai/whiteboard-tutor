import type { TutorView } from '@lib/shared/lesson.ts';
import { DEFAULT_TUTOR, TUTORS } from '@lib/shared/rules.mjs';

/** 清單裡這個編號的老師；找不到（刪掉了、清單壞掉）就是文老師。錯誤：無。副作用：無。 */
export const findTutor = (tutors: TutorView[], id: string): TutorView => tutors.find((t) => t.id === id) ?? tutors.find((t) => t.id === DEFAULT_TUTOR) ?? TUTORS[0];
