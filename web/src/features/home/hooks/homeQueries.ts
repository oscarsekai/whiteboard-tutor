import { queryOptions } from '@tanstack/react-query';
import { getDeletedLessons, getLessons, getTeachers } from '@/features/home/api/index.ts';

/** 備課中、正在寫的課狀態會自己變，首頁開著時定期重抓。 */
const REFRESH_MS = 5000;

export const lessonsQueryOptions = queryOptions({ queryKey: ['lessons'], queryFn: getLessons, refetchInterval: REFRESH_MS });
/** key 接在全部課程後面：重抓全部課程時一起重抓。 */
export const deletedLessonsQueryOptions = queryOptions({
  queryKey: [...lessonsQueryOptions.queryKey, 'deleted'],
  queryFn: getDeletedLessons,
});
export const teachersQueryOptions = queryOptions({ queryKey: ['teachers'], queryFn: getTeachers });
/** 新課會用的老師來源；還沒讀到、沒設定或已經刪掉時是 undefined。 */
export const sourceInUse = (teachers: Awaited<ReturnType<typeof getTeachers>> | undefined) =>
  teachers?.sources.find((s) => s.id === teachers.defaultId);
