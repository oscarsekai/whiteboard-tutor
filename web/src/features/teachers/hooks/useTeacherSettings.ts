import type { SourceView, TeacherList } from '@shared/lesson.ts';
import { isPlaceProblem } from '@shared/teacher-options.ts';
import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, errorCode } from '@/api/client.ts';
import { createTeacher, createTeacherTest, removeTeacher, updateDefaultTeacher, updateTeacher } from '@/features/teachers/api/index.ts';
import type { SourceInput } from '@/features/teachers/api/types.ts';
import { useText } from '@/shared/language/index.ts';
import { lookup, type Text } from '@/shared/text/index.ts';
import { afterPick } from './usePickTeacher.ts';
import { teachersQueryOptions } from './teachersQuery.ts';

const CHANGE_KEY = ['teachers', 'change'];

/** source 是 null 代表新增。goal：use 是通過之後設成新課要用的，test 只測。 */
export interface Change { source: SourceView | null; input: SourceInput; goal: 'test' | 'use'; onSaved(id: string): void }
/** used：換過去了。rejected：改的設定沒通過、沒有存，這是它的測試結果。 */
export interface Changed { used: boolean; rejected: SourceView | null }
const NOTHING: Changed = { used: false, rejected: null };

function problemText(e: Error, { teachers: t, list }: Text): string {
  const places =
    e instanceof ApiError ? e.items.flatMap((i) => (isPlaceProblem(i.reason) ? [t.placeProblem(i.name, t.places[i.reason])] : [])) : [];
  return places.length ? list(places) : lookup(t.problem, errorCode(e)) ?? t.problemDefault;
}

/**
 * 全部老師來源，以及存、測、設成預設、刪除。
 * - loading：status 是 pending，list 是 null。
 * - 錯誤：status 是 error（清單讀不到），retry() 重抓；problem 是上一次動作沒成功的原因，clearProblem() 收掉。測試沒通過不算錯誤，看來源的 check。
 * - 空資料：不會發生，內建三家一直都在。
 * busy：正在存、測或刪，這時 apply 與 remove 都不會動作；對話框關掉再打開也算，前一次還在做。
 * apply：使用中的來源先測改過之後的樣子，通過才存；其他的先存再測，要用而且已經通過的不重測。
 * 測試途中又從選單或別的分頁換成別家時，測完不會蓋掉後來選的。
 * 副作用：改設定檔、真的呼叫老師。函式每次 render 都是新的參考。
 */
export function useTeacherSettings() {
  const t = useText();
  const queryClient = useQueryClient();
  const query = useQuery(teachersQueryOptions);
  const { queryKey } = teachersQueryOptions;
  const keep = (list: TeacherList) => queryClient.setQueryData(queryKey, list);
  const keepOne = (view: SourceView) =>
    queryClient.setQueryData(
      queryKey,
      (list) =>
        list && {
          ...list,
          sources: list.sources.some((s) => s.id === view.id)
            ? list.sources.map((s) => (s.id === view.id ? view : s))
            : [...list.sources, view],
        },
    );

  const change = useMutation({
    mutationKey: CHANGE_KEY,
    async mutationFn({ source, input, goal, onSaved }: Change): Promise<Changed> {
      // 選單剛換的還在存時先等它：不然看到的使用中是舊的，它晚到還會蓋掉這裡選的
      const { defaultId: before } = await afterPick(queryClient, () => queryClient.fetchQuery(teachersQueryOptions));
      /** 設成新課要用的。測試最久要幾分鐘，途中又換成別家的話，照後來選的。回傳有沒有設。 */
      const useNow = (id: string) => afterPick(queryClient, async () => {
        const now = await queryClient.fetchQuery(teachersQueryOptions);
        if (now.defaultId === before) keep(await updateDefaultTeacher({ sourceId: id }));
        return now.defaultId === before;
      });
      if (source && source.id === before) {
        keepOne({ ...source, testing: true });
        const tested = await createTeacherTest(source.id, input);
        if (!tested.check?.ok) {
          // 影響測試的設定沒變時，沒通過也是已存設定的新結果：看清單裡是不是同一次測試
          const { sources } = await queryClient.fetchQuery(teachersQueryOptions);
          if (sources.find((s) => s.id === source.id)?.check?.at !== tested.check?.at) return { used: false, rejected: tested };
          onSaved(source.id);
          return NOTHING;
        }
        keepOne(tested);
        onSaved(source.id);
        if (goal === 'test') return NOTHING;
        return { used: await useNow(source.id), rejected: null };
      }
      const saved = await (source ? updateTeacher(source.id, input) : createTeacher(input));
      keepOne(saved);
      onSaved(saved.id);
      if (goal === 'test' || !saved.check?.ok) {
        keepOne({ ...saved, testing: true });
        const tested = await createTeacherTest(saved.id);
        keepOne(tested);
        if (goal === 'test' || !tested.check?.ok) return NOTHING;
      }
      return { used: await useNow(saved.id), rejected: null };
    },
    // 做到一半失敗時，先標上的「測試中」要換回 server 真正的狀態
    onSettled: () => queryClient.invalidateQueries({ queryKey }),
  });
  const removal = useMutation({ mutationKey: CHANGE_KEY, mutationFn: removeTeacher, onSuccess: keep });
  const busy = useIsMutating({ mutationKey: CHANGE_KEY }) > 0;
  const error = change.error ?? removal.error;
  const clearProblem = () => {
    change.reset();
    removal.reset();
  };
  return {
    status: query.status, list: query.data ?? null, retry: query.refetch, busy,
    problem: error && problemText(error, t), clearProblem,
    /** 沒成功的原因在 problem、rejected 或來源的 check。 */
    async apply(o: Change): Promise<Changed> {
      if (busy) return NOTHING;
      removal.reset();
      return change.mutateAsync(o).catch(() => NOTHING); // 原因已經在 change.error
    },
    async remove(id: string): Promise<boolean> {
      if (busy) return false;
      change.reset();
      return removal.mutateAsync(id).then(() => true, () => false);
    },
  };
}
export type TeacherSettingsState = ReturnType<typeof useTeacherSettings>;
