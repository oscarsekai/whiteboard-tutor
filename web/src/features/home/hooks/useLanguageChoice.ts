import type { Language } from '@lib/shared/lesson.ts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { updatePreferences } from '@/features/home/api/index.ts';
import { setLanguage, useLanguage } from '@/shared/language/index.ts';
import { preferencesQueryOptions } from '@/shared/hooks/useTutors/index.ts';

/**
 * 介面的語言，之後開的課也用它。
 * - loading：畫面馬上換，不等存好；連點時一個一個照順序存，最後存下來的是最後選的。
 * - 錯誤：notSaved 為 true，這次仍照選的顯示，重新整理會變回原本的。
 * - 空資料：不會發生。
 * 副作用：choose 換掉整個網頁的語言並記進 server。每次 render 都是新的參考。
 */
export function useLanguageChoice() {
  const queryClient = useQueryClient();
  const save = useMutation({
    scope: { id: 'pick-language' },
    mutationFn: (language: Language) => updatePreferences({ language }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: preferencesQueryOptions.queryKey }),
  });
  return {
    language: useLanguage(), notSaved: save.isError,
    choose: (language: Language) => {
      setLanguage(language);
      save.mutate(language);
    },
  };
}
