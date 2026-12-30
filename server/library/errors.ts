// 課程庫做不到時的原因。
import type { LessonStatus } from '../../shared/lesson.ts';

/** 給使用者看的錯誤：bin 印到 stderr、非 0 結束；server 轉成 HTTP 狀態碼。 */
export class LessonError extends Error {
  status: number;
  constructor(message: string, { status = 400 } = {}) {
    super(message);
    this.status = status;
  }
}

/** 格式不是這一版的課：不讀也不改。 */
export class UnsupportedLesson extends LessonError {
  constructor() {
    super('這堂課的格式不支援', { status: 409 });
  }
}

/** 這堂課在終端機那邊，網頁不能動。 */
export class InTerminal extends LessonError {
  constructor(status: Extract<LessonStatus, 'terminal' | 'terminal_preparing'>) {
    super(status === 'terminal' ? '這堂課正在終端機上課' : '終端機那邊正在準備這堂課，請稍候', { status: 409 });
  }
}
