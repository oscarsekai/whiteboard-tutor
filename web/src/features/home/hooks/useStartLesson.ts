import type { LessonMode } from '@shared/goals.ts';
import { isCheckCode } from '@shared/teacher-options.ts';
import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { ApiError, errorCode } from '@/api/client.ts';
import { createLesson } from '@/features/home/api/index.ts';
import type { NewLesson } from '@/features/home/api/types.ts';
import { useLanguage, useText } from '@/shared/language/index.ts';
import { lookup, type Text } from '@/shared/text/index.ts';
import { whyRefused } from '@/shared/utils/whyRefused/index.ts';
import { preferencesQueryOptions } from '@/shared/hooks/useTutors/index.ts';
import { lessonsQueryOptions, sourceInUse, teachersQueryOptions } from './homeQueries.ts';

/** 附上的教材：ids 是檢查通過的，blocked 是還不能開課；已經不在 server 上的用 expire 交回去。 */
export interface StartMaterials { ids: string[]; blocked: boolean; expire(ids: string[]): void }
/** 等還在存的換模型存好再做；saved 是最後那一次有沒有存成，沒在存就是 true。 */
export type AfterPick = <T>(queryClient: QueryClient, run: (saved: boolean) => Promise<T>) => Promise<T>;
/** 開課時一起帶的選擇：口吻、現在的老師來源、教材。 */
export interface StartChoices { tutor: string | null; sourceId: string | null; materials: StartMaterials }

/** 跟附上的教材有關的原因：教材改過之後就不成立了。 */
const MATERIAL_CODES = ['unreadable_by_teacher', 'too_long', 'over_limit', 'material_gone', 'teacher_unavailable', 'check_failed'];

const explain = (e: Error, t: Text): string => {
  const code = errorCode(e) ?? '';
  const items = e instanceof ApiError ? e.items : [];
  return [
    lookup(t.home.startProblem, code) ?? whyRefused(code, items, t) ?? t.home.startProblemDefault,
    ...items.map((i) => t.home.materialProblem(i.name, false, (code === 'unreadable_by_teacher' && whyRefused(code, [i], t)) || '')),
  ].join('\n');
};

/**
 * 首頁的開課表單，用現在的介面語言上課：主題、目的、補充問題、送出。
 * - loading：starting 為 true，這時不能再送；剛換的模型還沒存好時，包含等它的時間。
 * - 錯誤：problem 是給學習者看的原因，輸入的內容留著；剛換的模型沒存成時也不開課。
 * - 空資料：主題空白、也沒有教材時 canStart 為 false。
 * noTeacher：沒開成是因為沒有可以用的老師，這時也會叫一次 onNoTeacher。
 * detail：這個目的的補充問題選了哪個，沒選是 null；換到別的目的再換回來還在。clear：清掉主題，開始打下一堂。
 * 副作用：開成後換到那堂課的頁面；選的老師已經刪掉時重抓老師清單。回傳的函式每次 render 都是新的參考。
 */
export function useStartLesson({ tutor, sourceId, materials }: StartChoices, afterPick: AfterPick, onNoTeacher: () => void) {
  const t = useText();
  const language = useLanguage();
  const [topic, setTopic] = useState('');
  const [mode, setMode] = useState<LessonMode>('topic');
  const [details, setDetails] = useState<Partial<Record<LessonMode, string>>>({});
  const detail = details[mode];
  /** 上一次開課真的用的老師來源。 */
  const [askedSource, setAskedSource] = useState<string | null>(null);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const start = useMutation({
    // 剛選好馬上按開始，要等它存好，新課才會用剛選的
    mutationFn: (lesson: NewLesson) => afterPick(queryClient, async (saved) => {
      if (!saved) throw new ApiError('model_not_saved', 0);
      // 按下時畫面上可能還是換之前的，存好才讀得到這次用的
      setAskedSource(sourceInUse(queryClient.getQueryData(teachersQueryOptions.queryKey))?.id ?? null);
      return createLesson(lesson);
    }),
    onSuccess: ({ id }) => {
      void queryClient.invalidateQueries({ queryKey: lessonsQueryOptions.queryKey });
      return navigate({ to: '/lessons/$id', params: { id } });
    },
  });
  const code = errorCode(start.error) ?? '';
  const canStart = (topic.trim() !== '' || materials.ids.length > 0) && !materials.blocked && !start.isPending;
  // 教材改過、老師換過之後，跟教材有關的原因就不成立了
  const aboutMaterials = MATERIAL_CODES.includes(code) || isCheckCode(code);
  const outdated = aboutMaterials && (start.variables?.materialIds.join() !== materials.ids.join() || askedSource !== sourceId);
  return {
    topic,
    setTopic,
    mode,
    setMode,
    detail: detail ?? null,
    setDetail: (d: string) => setDetails({ ...details, [mode]: d }),
    canStart,
    starting: start.isPending,
    problem: start.error && !outdated ? explain(start.error, t) : null,
    noTeacher: code === 'no_teacher',
    clear: () => { setTopic(''); start.reset(); },
    submit: () => {
      if (!canStart) return;
      start.mutate({ topic, mode, ...(detail ? { detail } : {}), tutor, materialIds: materials.ids, language }, {
        onError: (e) => {
          if (errorCode(e) === 'no_teacher') onNoTeacher();
          if (errorCode(e) === 'tutor_deleted') void queryClient.invalidateQueries({ queryKey: preferencesQueryOptions.queryKey });
          if (errorCode(e) === 'material_gone' && e instanceof ApiError) materials.expire(e.items.flatMap((i) => i.id ?? []));
        },
      });
    },
  };
}
