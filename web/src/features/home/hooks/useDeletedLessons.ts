import { useQuery } from '@tanstack/react-query';
import { deletedRows } from '@/features/home/mappers/deletedRows/index.ts';
import { useText } from '@/shared/language/index.ts';
import { deletedLessonsQueryOptions } from './homeQueries.ts';

/**
 * 最近刪除的課，最近刪的在前面。
 * - loading：status 是 pending，rows 是空陣列。
 * - 錯誤：status 是 error，retry() 重抓。
 * - 空資料：status 是 success 且 rows 是空陣列。unreadable 是有幾堂讀不出來。
 * 副作用：無。
 */
export function useDeletedLessons() {
  const t = useText();
  const { data, status, refetch } = useQuery(deletedLessonsQueryOptions);
  // 哪一天刪的要看現在的日期，所以每次畫的時候才算
  return { status, retry: refetch, rows: deletedRows(data?.lessons ?? [], new Date(), t), unreadable: data?.unreadable ?? 0 };
}
