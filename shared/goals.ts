// 開課時選的目的與補充問題：網頁、API、老師收到的內容用同一份。沒有副作用、不丟錯。

/** 目的的代號是課程的模式，寫在課程資料裡，不改。 */
export const LESSON_MODES = ['topic', 'exam', 'homework'] as const;
/** 目的的代號。 */
export type LessonMode = (typeof LESSON_MODES)[number];

/** 補充問題；弄懂觀念沒有。answers 的 key 是 API 的 detail，存進課程資料。 */
export const FOLLOW_UP: Record<LessonMode, { question: string; answers: Record<string, string> } | null> = {
  topic: null,
  exam: { question: '什麼時候考', answers: { today: '今天', tomorrow: '明天', week: '這週', later: '還有一陣子' } },
  homework: { question: '現在的狀況', answers: { not_started: '不知道怎麼開始', stuck: '算到一半卡住', check: '算完想檢查' } },
};

const isMode = (mode: string): mode is LessonMode => LESSON_MODES.some((m) => m === mode);

/** 這個模式的補充問題與答案；模式或答案不認得時 null。 */
export function followUp(mode: string, detail: string | null): { question: string; answer: string } | null {
  const asked = isMode(mode) ? FOLLOW_UP[mode] : null;
  if (!asked || detail === null || !Object.hasOwn(asked.answers, detail)) return null;
  return { question: asked.question, answer: asked.answers[detail] };
}
