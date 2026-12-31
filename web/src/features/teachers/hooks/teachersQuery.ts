import { queryOptions } from '@tanstack/react-query';
import { getTeachers } from '@/features/teachers/api/index.ts';

/** 別的分頁或正在備課的課也會讓老師被測；測試中定期重抓，才知道什麼時候測完。 */
const TESTING_REFRESH_MS = 1500;

/** key 跟首頁的 teachersQueryOptions 一樣：在這裡改了，首頁右上角跟著變。 */
export const teachersQueryOptions = queryOptions({
  queryKey: ['teachers'],
  queryFn: getTeachers,
  refetchInterval: (query) => (query.state.data?.sources.some((s) => s.testing) ? TESTING_REFRESH_MS : false),
});
