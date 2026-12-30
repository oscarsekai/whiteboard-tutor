import { useQuery } from '@tanstack/react-query';
import { teachersQueryOptions } from './teachersQuery.ts';

/**
 * 全部老師來源，只讀。
 * - loading：status 是 pending，sources 是空陣列。
 * - 錯誤：status 是 error，retry() 重抓。
 * - 空資料：不會發生，內建三家一直都在，不能用的 available 是 false。
 * 副作用：無。
 */
export function useTeachers() {
  const { status, data, refetch } = useQuery(teachersQueryOptions);
  return { status, sources: data?.sources ?? [], retry: refetch };
}
