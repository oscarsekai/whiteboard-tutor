import type { NewMaterial } from '@shared/lesson.ts';
import { useMutation } from '@tanstack/react-query';
import { useCallback } from 'react';
import { ApiError, errorCode, readFileData } from '@/api/client.ts';
import { createMaterial, removeMaterial } from '@/features/classroom/api/index.ts';
import { useText } from '@/shared/language/index.ts';
import { lookup, type Text } from '@/shared/text/index.ts';
import { whyRefused } from '@/shared/utils/whyRefused/index.ts';
import type { Confirming } from './useUnreadable.ts';

/** 上課中匯入的一份：檔案或網址，以及一起說的話；forTurn 是回答哪一回合。 */
export interface Import { source: File | string; text: string; forTurn?: number }

const explain = (e: unknown, t: Text): string => {
  const code = errorCode(e) ?? '';
  return (
    whyRefused(code, e instanceof ApiError ? e.items : [], t) ??
    lookup(t.lesson.importProblem, code) ??
    t.lesson.importProblemDefault
  ).replace(/[。.]$/, '');
};

/**
 * 這堂課的教材：上課中匯入、超過上限時移除。
 * - loading：removing 是正在移除哪一份，沒有時 null，這時再按不會重複送出；匯入中由呼叫端自己等 add 的結果。
 *   進行中再匯入另一份會排隊，一份一份送。
 * - 錯誤：add 不丟錯，回傳沒收下的原因，收下了是 null；removeFailed 為 true 是沒有移除成。
 * - 空資料：不適用。
 * 副作用：匯入會寫進課堂紀錄並讓老師開始寫；移除會刪掉檔案。add 換語言時才換，remove 每次 render 都是新的。
 */
export function useLessonMaterials(id: string, confirming: Confirming) {
  const t = useText();
  const { mutateAsync } = useMutation({
    scope: { id: `import-${id}` },
    mutationFn: async ({ source, ...said }: Import) => {
      const input: NewMaterial =
        typeof source === 'string'
          ? { kind: 'url', url: source, ...said }
          : { kind: 'file', name: source.name, data: await readFileData(source), ...said };
      return confirming((confirmed) => createMaterial(id, input, confirmed));
    },
  });
  const add = useCallback(async (one: Import): Promise<string | null> => mutateAsync(one)
    .then(() => null, (e: unknown) => explain(e, t)), [mutateAsync, t]);
  const removal = useMutation({ mutationFn: (materialId: string) => removeMaterial(id, materialId) });
  return {
    add,
    removing: removal.isPending ? removal.variables : null,
    removeFailed: removal.isError,
    remove: (materialId: string) => {
      if (!removal.isPending) removal.mutate(materialId);
    },
  };
}
