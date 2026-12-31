import type { TeacherChoice } from '@shared/lesson.ts';
import { useMutation } from '@tanstack/react-query';
import { ApiError, errorCode } from '@/api/client.ts';
import { updateTeacher } from '@/features/classroom/api/index.ts';
import { toUnreadable } from '@/features/classroom/mappers/unreadable/index.ts';
import { useText } from '@/shared/language/index.ts';
import { lookup, type Text } from '@/shared/text/index.ts';

/** 沒換成。unreadable 不是 null：只是讀不到這幾份教材，學習者確認了就能換；其他原因看 text。 */
export interface NotChanged { choice: TeacherChoice; unreadable: string[] | null; text: string }

function explain(e: Error, choice: TeacherChoice, t: Text): NotChanged {
  const code = errorCode(e) ?? '';
  const items = e instanceof ApiError ? toUnreadable(e.items, t) : [];
  const text = [lookup(t.lesson.changeProblem, code) ?? t.lesson.changeProblemDefault, ...items.map(t.bullet)].join('\n');
  return { choice, unreadable: code === 'confirm' ? items : null, text };
}

/**
 * 換這堂課的 AI 與模型。狀態放在頁面上，選單關掉再打開也還在。
 * - loading：changing 是最後一次要換成的那一個，沒在換時 null。連點時一個一個照順序送，最後存下來的是最後點的。
 * - 錯誤：notChanged 是最後一次沒換成的原因；dismiss() 收掉。change 不丟錯，回傳沒換成的原因，換好了是 null。
 * - 空資料：不適用。
 * 副作用：寫入這堂課的來源與模型，下一次叫 AI 時生效。函式每次 render 都是新的參考。
 */
export function useChangeTeacher(id: string) {
  const t = useText();
  const { mutateAsync, isPending, variables, error, reset } = useMutation({
    scope: { id: `teacher-${id}` },
    mutationFn: (o: { choice: TeacherChoice; confirmed: boolean }) => updateTeacher(id, o.choice, o.confirmed),
  });
  return {
    changing: isPending ? variables.choice : null,
    notChanged: error && variables ? explain(error, variables.choice, t) : null,
    // 只收掉已經說明過的：剛點完就收起選單時，畫面還不知道正在換，照樣要等它的結果
    dismiss: () => { if (error) reset(); },
    change: (choice: TeacherChoice, confirmed: boolean): Promise<NotChanged | null> =>
      mutateAsync({ choice, confirmed }).then(
        () => null,
        (e: Error) => explain(e, choice, t),
      ),
  };
}
