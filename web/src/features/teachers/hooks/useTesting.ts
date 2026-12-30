import { useQuery } from '@tanstack/react-query';
import { teachersQueryOptions } from './teachersQuery.ts';

const POLL_MS = 1000;

/**
 * 某個來源是不是正在被檢查，用到的元件還在畫面上時定期問。sourceId 是 null 看預設的那一個。
 * - loading、錯誤、空資料：都當成沒有在檢查（false），只影響提示文字。
 * 副作用：無（只讀）。
 */
export function useTesting(sourceId: string | null): boolean {
  const { data } = useQuery({ ...teachersQueryOptions, refetchInterval: POLL_MS });
  return data?.sources.find((s) => s.id === (sourceId ?? data.defaultId))?.testing ?? false;
}
