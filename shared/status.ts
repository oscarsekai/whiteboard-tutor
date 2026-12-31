import type { LessonStatus } from './lesson.ts';

/** 課在終端機那邊（正在上，或正在準備）：網頁只能看，不能動。副作用：無。 */
export const inTerminal = (status: LessonStatus): status is 'terminal' | 'terminal_preparing' =>
  status === 'terminal' || status === 'terminal_preparing';

/** 網頁的老師正在寫這堂課（備課、上課、收尾），含還在排隊的：終端機不能寫，教材正在用、不能移除。錯誤：無。副作用：無。 */
export const webWriting = (status: LessonStatus): boolean => ['preparing', 'writing', 'closing'].includes(status);
