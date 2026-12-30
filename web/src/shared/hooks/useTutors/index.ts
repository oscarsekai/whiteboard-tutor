import type { Language, TutorView } from '@lib/shared/lesson.ts';
import { tutorIn, TUTORS } from '@lib/shared/rules.mjs';
import { queryOptions, useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { getPreferences } from '@/shared/api/preferences/index.ts';
import { useLanguage } from '@/shared/language/index.ts';

/** 全部老師與上次選的，每個 feature 共用同一份：哪裡改了就重抓這一個 key。錯誤：抓不到時是 query 的 error。副作用：無。 */
export const preferencesQueryOptions = queryOptions({ queryKey: ['preferences'], queryFn: getPreferences });

/**
 * 現在的全部老師，內建的在前、自訂的在後；內建的名字與介紹用 language，沒給就用介面的語言。
 * - loading、錯誤：只有內建的五位。
 * - 空資料：不會發生。
 * broken：自訂老師的清單檔讀不出來，這時只有內建的。
 * 副作用：無（只讀）。同一份資料、同一種語言的 tutors 是同一個參考。
 */
export function useTutors(language?: Language): { tutors: TutorView[]; broken: boolean } {
  const { data } = useQuery(preferencesQueryOptions);
  const page = useLanguage();
  const shown = language ?? page;
  const saved: TutorView[] = data?.tutors ?? TUTORS;
  const tutors = useMemo(() => saved.map((t) => tutorIn(t, shown)), [saved, shown]);
  return { tutors, broken: data?.customBroken ?? false };
}
