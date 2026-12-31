// 檢查白板指令時共用的小東西：還沒檢查過的欄位、講的話的長度。只有純函式。
import { charCount, nonEmpty } from '../rules.ts';

/** 還沒檢查過的一條指令。 */
export type Fields = Record<string, unknown>;
/** 不是物件時 null。 */
export const fieldsOf = (v: unknown): Fields | null => (v && typeof v === 'object' ? { ...v } : null);

/** 一段講稿（逐步講解的每一步也是）、write 的 task 最多幾字。 */
export interface WordLimits { words: number; task: number }

/** 講的話：有字，而且不超過上限。 */
export function wordsProblems(at: string, words: unknown, limits: WordLimits): string[] {
  if (!nonEmpty(words)) return [`${at}要有 words（要講的話）`];
  return charCount(words) > limits.words ? [`${at}的 words 超過 ${limits.words} 字（${charCount(words)} 字）`] : [];
}
