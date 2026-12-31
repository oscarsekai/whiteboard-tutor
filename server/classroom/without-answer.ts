// 停下來的原因：解題課、準備考試的課下課前，不能讓學習者從這裡看到答案。
import type { HomeRecord, LessonFiles } from '../library/index.ts';
import { answersHidden, hiddenDetail, withoutExtraTitles } from '../../shared/board/blueprint.ts';

/** 這些原因的細節是我們自己寫的，或跟這堂課的內容無關；其他的可能帶著老師程式印出來的原文。 */
const SAFE_DETAILS = ['unreadable', 'check_failed', 'teacher_unavailable'];

/** 原文可能是截掉標題的教案，認不出哪一段是答案，所以整段不留。 */
export function withoutAnswer(error: HomeRecord['error'], { head, events, home }: LessonFiles): HomeRecord['error'] {
  if (!error?.detail || !answersHidden(head.mode, events, home?.reopened)) return error;
  if (error.code === 'bad_plan') return { ...error, detail: withoutExtraTitles(error.detail) };
  if (SAFE_DETAILS.includes(error.code)) return error;
  return { ...error, detail: hiddenDetail(head.mode, head.language) };
}
