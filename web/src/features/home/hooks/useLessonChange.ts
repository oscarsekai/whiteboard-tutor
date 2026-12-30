import { useMutation, useQueryClient } from '@tanstack/react-query';
import { errorCode } from '@/api/client.ts';
import { purgeLesson, removeLesson, restoreLesson, updateTitle } from '@/features/home/api/index.ts';
import { useText } from '@/shared/language/index.ts';
import { lookup } from '@/shared/text/index.ts';
import { lessonsQueryOptions } from './homeQueries.ts';

/**
 * 在課程紀錄裡動一堂課：改名、刪除、移回、永久刪除。清單重抓、畫面也換好之後才叫 onDone，那時這一列可能已經不在了。
 * - loading：busy 為 true，這時再按不會重複送出；刪除正在寫的課要先等老師停下來。
 * - 錯誤：problem 是給學習者看的原因，清單照樣重抓，可以再按一次。
 * - 空資料：不適用。
 * 副作用：改動 server 上的課；purge 救不回來。函式每次 render 都是新的參考。
 */
export function useLessonChange(id: string, onDone: () => void) {
  const { home: t } = useText();
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: lessonsQueryOptions.queryKey });
  const { mutate, isPending, error } = useMutation({
    mutationFn: (act: () => Promise<unknown>) => act(),
    onSuccess: async () => {
      await refresh();
      // 資料層在下一輪才通知畫面；等它畫好，onDone 才看得出焦點有沒有掉
      await new Promise((r) => setTimeout(r));
      onDone();
    },
    onError: refresh,
  });
  const run = (act: () => Promise<unknown>) => { if (!isPending) mutate(act); };
  return {
    busy: isPending, problem: error ? lookup(t.recordProblem, errorCode(error)) ?? t.recordProblemDefault : null,
    rename: (title: string) => run(() => updateTitle(id, title)),
    remove: () => run(() => removeLesson(id)),
    restore: (deletedAt: string) => run(() => restoreLesson(id, deletedAt)),
    purge: (deletedAt: string) => run(() => purgeLesson(id, deletedAt)),
  };
}
