import { useMutation } from '@tanstack/react-query';
import { errorCode } from '@/api/client.ts';
import { createTakeover } from '@/features/classroom/api/index.ts';
import { useText } from '@/shared/language/index.ts';
import { lookup } from '@/shared/text/index.ts';

/**
 * 從網頁接手正在終端機上的課。
 * - loading：taking 為 true，最久一分半鐘；這時再按不會重複送出。
 * - 錯誤：problem 是給學習者看的原因，課還在終端機那邊，可以再按一次。
 * - 空資料：不適用。
 * 副作用：終端機那邊的白板 server 結束，之後終端機不能再寫這堂課；新的狀態由推送送來。take 每次 render 都是新的參考。
 */
export function useTakeover(id: string) {
  const { lesson: t } = useText();
  const { mutate, isPending, error } = useMutation({ mutationFn: () => createTakeover(id) });
  const code = errorCode(error);
  // 錯誤碼跟改名、刪除的一樣，但接手時是等鎖的那一下又開了一個，說法不同
  const why = code === 'terminal' ? t.takeoverReopened : lookup(t.takeoverProblem, code);
  return {
    taking: isPending,
    problem: error ? why ?? t.takeoverProblemDefault : null,
    take: () => {
      if (!isPending) mutate();
    },
  };
}
