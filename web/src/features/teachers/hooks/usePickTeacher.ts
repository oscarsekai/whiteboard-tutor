import type { SourceView } from '@shared/lesson.ts';
import { MutationObserver, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { errorCode } from '@/api/client.ts';
import { updateDefaultTeacher } from '@/features/teachers/api/index.ts';
import type { Picked } from '@/features/teachers/types/index.ts';
import { useText } from '@/shared/language/index.ts';
import { lookup } from '@/shared/text/index.ts';
import { teachersQueryOptions } from './teachersQuery.ts';

/** 換模型依序送的那一排。 */
const PICK_SCOPE = { id: 'pick-teacher' };
const PICK_KEY = ['pick-teacher'];
/**
 * 排進換模型的那一排：前面還在存的都做完才執行 run，之後才點的等它做完。
 * saved：排進來時還在存的最後一次有沒有存成，沒在存就是 true。
 * 錯誤：run 丟的錯照樣丟出。副作用：只有 run 做的事。
 */
export function afterPick<T>(queryClient: QueryClient, run: (saved: boolean) => Promise<T>): Promise<T> {
  const last = queryClient.getMutationCache().findAll({ mutationKey: PICK_KEY, status: 'pending' }).at(-1);
  const turn = new MutationObserver(queryClient, { scope: PICK_SCOPE, mutationFn: () => run(last?.state.status !== 'error') });
  return turn.mutate().finally(() => turn.reset());
}

/**
 * 改新課要用的 AI 與模型，點了就換。
 * - loading：清單還沒讀到時 sources 是空陣列、value 是 null。
 * - 錯誤：problem 是沒存成的原因，value 回到上一次存成的。
 * - 空資料：一個能用的都沒有時 value 是 null。
 * value：存的途中先顯示剛選的那一個。連點時一個一個照順序送，最後存下來的是最後點的。
 * dismiss() 收掉 problem。
 * 副作用：寫進老師設定檔。函式每次 render 都是新的參考。
 */
export function usePickTeacher() {
  const { teachers: t } = useText();
  const queryClient = useQueryClient();
  const { data } = useQuery(teachersQueryOptions);
  const pick = useMutation({
    mutationKey: PICK_KEY,
    scope: PICK_SCOPE,
    // 自己填的指令沒有模型可改，只換預設
    mutationFn: ({ source, next }: { source: SourceView; next: Picked }) =>
      updateDefaultTeacher(source.kind === 'command' ? { sourceId: source.id } : next),
    // 回傳 promise：重抓完才算做完，畫面不會先閃回舊的，下一個也不會被舊回應蓋掉
    onSettled: () => queryClient.invalidateQueries({ queryKey: teachersQueryOptions.queryKey }),
  });
  const inUse = data?.sources.find((s) => s.id === data.defaultId);
  const saved: Picked | null = inUse ? { sourceId: inUse.id, model: inUse.model, effort: inUse.effort } : null;
  return {
    sources: data?.sources ?? [],
    value: pick.isPending ? pick.variables.next : saved,
    pick: (source: SourceView, next: Picked) => pick.mutate({ source, next }),
    // 只收掉已經說明過的：剛點完就收起選單時，畫面還不知道正在存，照樣要等它的結果
    dismiss: () => { if (pick.isError) pick.reset(); },
    problem: pick.error ? lookup(t.problem, errorCode(pick.error)) ?? t.problemDefault : null,
  };
}
