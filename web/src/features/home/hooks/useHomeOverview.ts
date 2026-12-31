import { useQuery } from '@tanstack/react-query';
import { RESUMABLE } from '@/features/home/constants/lessonStatus/index.ts';
import { errorCode } from '@/api/client.ts';
import { lessonsQueryOptions, sourceInUse, teachersQueryOptions } from './homeQueries.ts';

/**
 * 首頁要放的東西：全部的課、有幾堂讀不出來（unreadable）、最近沒上完的那一堂、現在用哪個老師來源（sourceId）。
 * - loading：status 是 pending，lessons 是空陣列、unreadable 是 0、next、sourceId 是 null、hasTeacher 是 false。
 * - 錯誤：status 是 error（課程讀不到），retry() 重抓；teacherFailed 是 unread（老師來源讀不到）或 no_entry（這個瀏覽器沒有有效的網頁權杖），沒事時是 null。
 * - 空資料：status 是 success、lessons 是空陣列而且 unreadable 是 0，代表還沒上過課。
 * 副作用：無（只讀，定期重抓）。
 */
export function useHomeOverview() {
  const lessons = useQuery(lessonsQueryOptions);
  const teachers = useQuery(teachersQueryOptions);
  const all = lessons.data?.lessons ?? [];
  const inUse = sourceInUse(teachers.data);
  const teacherFailed = !teachers.isError ? null : errorCode(teachers.error) === 'no_entry' ? 'no_entry' as const : 'unread' as const;
  return {
    status: lessons.status,
    teacherFailed,
    retry: lessons.refetch,
    lessons: all,
    unreadable: lessons.data?.unreadable ?? 0,
    next: all.find((l) => RESUMABLE.includes(l.status)) ?? null,
    hasTeacher: inUse !== undefined, sourceId: inUse?.id ?? null,
  };
}
