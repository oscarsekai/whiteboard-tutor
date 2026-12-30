import type { LessonStatus } from './lesson.ts';

/** 課在終端機那邊（正在上，或正在準備）：網頁只能看，不能動。副作用：無。 */
export const inTerminal = (status: LessonStatus): status is 'terminal' | 'terminal_preparing' =>
  status === 'terminal' || status === 'terminal_preparing';

/** 老師正在用這堂課的教材，這時不能移除。副作用：無。 */
export const usingMaterials = (status: LessonStatus): boolean => ['preparing', 'writing', 'closing'].includes(status);
