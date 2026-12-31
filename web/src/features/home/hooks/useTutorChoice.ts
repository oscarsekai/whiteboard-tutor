import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { errorCode } from '@/api/client.ts';
import { updatePreferences } from '@/features/home/api/index.ts';
import { useText } from '@/shared/language/index.ts';
import { preferencesQueryOptions, useTutors } from '@/shared/hooks/useTutors/index.ts';
import { findTutor } from '@/shared/utils/findTutor/index.ts';

/**
 * 下一堂新課用哪位老師。
 * - loading：tutor、newLessonTutorId 是 null，tutors 是空陣列。
 * - 錯誤：problem 是讀不到或沒換成的原因，維持原本那位。
 * - 空資料：不會發生，內建的五位一直都在。
 * tutor 是畫面上的那一位。newLessonTutorId 是開課要送的編號，null 是沿用記住的那位。customBroken：自訂老師的清單檔讀不出來；這時畫面是文老師，記住的可能是別人，所以開課不指定，課程才會記原本那位。
 * 副作用：choose 記住這次選的。choose 回傳有沒有換成，每次 render 都是新的參考。
 */
export function useTutorChoice() {
  const { home: t } = useText();
  const queryClient = useQueryClient();
  const query = useQuery(preferencesQueryOptions);
  const { queryKey } = preferencesQueryOptions;
  const save = useMutation({
    scope: { id: 'pick-tutor' },
    mutationFn: (tutor: string) => updatePreferences({ tutor }),
    onSuccess: (saved) => queryClient.setQueryData(queryKey, saved),
    onError: () => queryClient.invalidateQueries({ queryKey }),
  });
  const all = useTutors().tutors;
  const tutors = query.data ? all : [];
  // 剛選、還沒存好時就用新的：選完馬上開課也要是這一位
  const picking = save.isPending ? save.variables : null;
  const shownId = picking ?? query.data?.tutor ?? null;
  const customBroken = query.data?.customBroken ?? false;
  let problem: string | null = null;
  if (query.isError) problem = t.tutorsUnread;
  else if (save.error) problem = errorCode(save.error) === 'tutor_deleted' ? t.tutorDeleted : t.tutorNotChanged;
  return {
    tutors,
    tutor: shownId === null ? null : findTutor(tutors, shownId),
    newLessonTutorId: customBroken ? picking : shownId,
    customBroken,
    problem,
    choose: (id: string): Promise<boolean> => save.mutateAsync(id).then(() => true, () => false),
  };
}
