import type { SourceView } from '@lib/shared/lesson.ts';
import { useState } from 'react';
import { missingField } from '@/features/teachers/domain/missingField/index.ts';
import { toSourceFields, toSourceInput } from '@/features/teachers/mappers/sourceInput/index.ts';
import type { SourceFields, SourceKind } from '@/features/teachers/types/index.ts';
import { useText } from '@/shared/language/index.ts';

/**
 * 一個來源的設定表單；source 是 null 代表新增。存好之後換一個 key 重新掛上，欄位才會是新的。
 * - loading：不會發生，內容由外面給。
 * - 錯誤：missing 是還差什麼，null 代表可以送出。
 * - 空資料：新增時欄位都是空白。
 * edited：改過還沒存。副作用：無。setField 每次 render 都是新的參考。
 */
export function useSourceForm(kind: SourceKind, source: SourceView | null) {
  const t = useText();
  const [fields, setFields] = useState(() => toSourceFields(source));
  const [edited, setEdited] = useState(false);
  return {
    fields, edited, missing: missingField(kind, fields, source, t), input: toSourceInput(kind, fields),
    setField<K extends keyof SourceFields>(key: K, value: SourceFields[K]) {
      setEdited(true);
      setFields((before) => ({ ...before, [key]: value }));
    },
  };
}
export type SourceForm = ReturnType<typeof useSourceForm>;
