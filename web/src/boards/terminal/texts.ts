// 終端機白板頁自己的提示。終端機的訊息只有中文，這裡跟著它。
export const STATUS = {
  planning: '老師正在備課…',
  preparing: '老師正在準備…',
  continuing: '老師繼續寫…',
  closing: '老師正在收尾…',
  over: '已下課',
  failed: '送出失敗，請再試一次',
  tutorUnread: '讀不到現在是哪位老師，請重新整理再看一次',
};
export const nextTutor = (name: string): string => `下一回合換${name}講`;

/** 學習者剛送出的一件事；面板上會回顯。 */
export interface Said { type?: string; text?: string; target?: { excerpt?: string }; state?: string }
/** 面板上回顯的那句：點區塊提問時帶上問的是哪一段，互動圖帶上調到的狀態。 */
export function saidOf({ type, text = '', target, state }: Said): string {
  if (type === 'interactive') return `${text}（${state}）`;
  return type === 'item' && target?.excerpt ? `${text}：「${target.excerpt.replace(/\s+/g, ' ')}」` : text;
}
