import type { LearnerEvent } from '@shared/lesson.ts';
import { isCheckCode, type CheckCode } from '@shared/teacher-options.ts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef } from 'react';
import { errorCode } from '@/api/client.ts';
import { createEvent, getLesson, updateSeen, updateTutor } from '@/features/classroom/api/index.ts';
import { preferencesQueryOptions } from '@/shared/hooks/useTutors/index.ts';
import type { Confirming } from './useUnreadable.ts';

const SEEN_RETRY_MS = 1000;

/**
 * - tutor_deleted：選的自訂老師已經刪掉了
 * - answered：這一題已經答過
 * - no_teacher：這堂課的老師不能用
 * - over_limit：這堂課的教材超過上限
 * - too_long：這段話加上教材，老師收不下
 * - terminal：剛剛在終端機打開了
 * - check_failed：老師沒通過檢查
 * - agent_login、api_login 等：測看圖時才知道老師沒登入、額度用完、型號不能用、連不上
 * - unconfirmed：老師讀不到一些教材，學習者沒有要繼續
 * - no_entry：通行證失效
 * - network：連不到
 * - broken_file：存檔壞了
 * - failed：沒送成，可以再試
 */
export type Sent =
  | 'ok'
  | 'answered'
  | 'no_teacher'
  | 'over_limit'
  | 'too_long'
  | 'terminal'
  | 'tutor_deleted'
  | 'check_failed'
  | CheckCode
  | 'unconfirmed'
  | 'no_entry'
  | 'network'
  | 'broken_file'
  | 'failed';
/** API 的錯誤碼是哪一種沒送成；不在裡面的是 failed。 */
const NOT_SENT: Record<string, Sent> = {
  answered: 'answered',
  teacher_unavailable: 'no_teacher',
  over_limit: 'over_limit',
  too_long: 'too_long',
  terminal: 'terminal',
  tutor_deleted: 'tutor_deleted',
  check_failed: 'check_failed',
  confirm: 'unconfirmed',
  no_entry: 'no_entry',
  network: 'network',
  broken_file: 'broken_file',
};
const notSent = (e: unknown): Sent => {
  const code = errorCode(e) ?? '';
  return isCheckCode(code) ? code : NOT_SENT[code] ?? 'failed';
};

/**
 * 學習者在這堂課做的事。
 * - loading：sending 為 true；送出中再送、再換口吻都直接當成沒送成，不會重複送出。
 * - 錯誤：send 與 changeTutor 不丟錯，用回傳值說明；saveSeen 連不到時一直重試，其他錯誤用 seenFailed 說明。
 * - 空資料：不適用。
 * 副作用：寫入這堂課的事件、口吻與看到哪一條。回傳的函式都是穩定的參考。
 */
export function useLessonActions(id: string, confirming: Confirming) {
  const { mutateAsync, isPending } = useMutation({
    mutationFn: ({ event, confirmed }: { event: LearnerEvent; confirmed: boolean }) => createEvent(id, event, confirmed),
  });
  const busy = useRef(false);
  const send = useCallback(async (event: LearnerEvent): Promise<Sent> => {
    if (busy.current) return 'failed';
    busy.current = true;
    try {
      await confirming((confirmed) => mutateAsync({ event, confirmed }));
      return 'ok';
    } catch (e) {
      return notSent(e);
    } finally {
      busy.current = false;
    }
  }, [mutateAsync, confirming]);

  const changing = useRef(false);
  const queryClient = useQueryClient();
  const { mutateAsync: saveTutor } = useMutation({
    mutationFn: (tutor: string) => updateTutor(id, tutor),
    // 換老師也記成下一堂的預設；沒換成可能是清單變了
    onSettled: () => queryClient.invalidateQueries({ queryKey: preferencesQueryOptions.queryKey }),
  });
  const changeTutor = useCallback(async (tutor: string): Promise<Sent> => {
    if (changing.current) return 'failed';
    changing.current = true;
    try {
      await saveTutor(tutor);
      return 'ok';
    } catch (e) {
      return notSent(e);
    } finally {
      changing.current = false;
    }
  }, [saveTutor]);

  // 看到哪一條：一次只送一個，途中又往前就接著送最新的
  const seen = useRef({ latest: 0, saved: 0, sending: false });
  const { mutateAsync: putSeen, isError: seenFailed } = useMutation({
    mutationFn: (count: number) => updateSeen(id, count),
    retry: (_n, e) => errorCode(e) === 'network',
    retryDelay: SEEN_RETRY_MS,
  });
  const saveSeen = useCallback(async (count: number): Promise<void> => {
    const s = seen.current;
    s.latest = Math.max(s.latest, count);
    if (s.sending) return;
    s.sending = true;
    try {
      while (s.saved < s.latest) {
        const target = s.latest;
        await putSeen(target);
        s.saved = target;
      }
    } catch {
      // 失敗已經反映在 seenFailed；下一條播完時會再送一次
    } finally {
      s.sending = false;
    }
  }, [putSeen]);
  useEffect(() => { seen.current = { latest: 0, saved: 0, sending: false }; }, [id]);

  const loadBlueprint = useCallback(async () => (await getLesson(id)).blueprint, [id]);
  return { send, sending: isPending, changeTutor, saveSeen, seenFailed, loadBlueprint };
}
