import type { ModelOption, SourceView } from '@lib/shared/lesson.ts';
import { useQueries } from '@tanstack/react-query';
import { getModels } from '@/features/teachers/api/index.ts';

/** 問到的清單沿用多久；問不到的不記，下次打開再問。 */
const KEEP_MS = 10 * 60_000;

/** ready：問到了；loading：還在問；unreadable：問不到。 */
export type ModelsStatus = 'ready' | 'loading' | 'unreadable';

/**
 * 每個裝好的 agent 現在有哪些模型。自己填的指令與模型 API 不問。
 * - loading：status(id) 是 loading，modelsOf(id) 是 null。
 * - 錯誤：status(id) 是 unreadable，modelsOf(id) 是 null。
 * - 空資料：不會發生，問不到就算錯誤。
 * 副作用：無（只讀）。回傳的函式每次 render 都是新的參考。
 */
export function useModels(sources: SourceView[]) {
  const agents = sources.filter((s) => s.kind === 'agent' && s.available);
  const results = useQueries({
    queries: agents.map((s) => ({
      // 不放在 ['teachers'] 底下：改設定時重抓來源，不用連清單一起重問
      queryKey: ['teacher-models', s.id],
      queryFn: () => getModels(s.id),
      staleTime: (query: { state: { data?: { models: ModelOption[] | null } } }) => (query.state.data?.models ? KEEP_MS : 0),
      retry: false,
      refetchOnWindowFocus: false,
    })),
  });
  const of = (id: string) => results[agents.findIndex((s) => s.id === id)];
  return {
    modelsOf: (id: string) => of(id)?.data?.models ?? null,
    status: (id: string): ModelsStatus => {
      const r = of(id);
      if (!r || r.data?.models) return 'ready';
      return r.isPending ? 'loading' : 'unreadable';
    },
  };
}
