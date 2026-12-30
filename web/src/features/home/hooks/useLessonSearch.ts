import type { LessonSummary } from '@lib/shared/lesson.ts';
import { titleMatches } from '@lib/shared/search.ts';
import { useState } from 'react';
import { lessonGroups } from '@/features/home/mappers/lessonGroups/index.ts';
import { useText } from '@/shared/language/index.ts';

/**
 * 在課程紀錄裡找課，結果分好組。
 * - loading、錯誤：不會有，只看已經讀到的課。
 * - 空資料：groups 是空陣列；notFound 為 true 是有打字但沒有符合的，否則是還沒上過課。
 * 輸入法選字中照樣找；還沒變成字的注音、拼音找不到東西時，維持選字前的結果。
 * 副作用：無。type 每次 render 都是新的參考。
 */
export function useLessonSearch(lessons: LessonSummary[]) {
  const t = useText();
  const [text, setText] = useState('');
  const [query, setQuery] = useState(''); // 現在照哪個字找
  const matching = (q: string) => lessons.filter((l) => titleMatches(l.title, q));
  const found = matching(query);
  return {
    text, groups: lessonGroups(found, new Date(), t), notFound: query.trim() !== '' && !found.length,
    type(next: string, composing: boolean) {
      setText(next);
      if (!composing || matching(next).length) setQuery(next);
    },
  };
}
