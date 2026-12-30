import type { LessonStatus } from '@lib/shared/lesson.ts';

/** 首頁「接著上」會挑的狀態。 */
export const RESUMABLE: LessonStatus[] = ['ready', 'interrupted', 'writing'];
/** 不用再標出來提醒的狀態。 */
export const FINISHED: LessonStatus[] = ['closing', 'done'];
