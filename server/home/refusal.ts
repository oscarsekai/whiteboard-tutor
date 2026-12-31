// 進不來、做不到時的原因，以及各種錯誤各回什麼狀態碼。
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import type { z } from 'zod';
import { FlowProblem } from '../classroom/index.ts';
import { BrokenFile } from '../files/index.ts';
import { LessonError, UnsupportedLesson } from '../library/errors.ts';
import { TutorProblem } from '../library/tutors.ts';
import { MaterialProblem } from '../library/uploads.ts';
import { SourceProblem } from '../teacher/index.ts';
import type { ApiProblem } from '../../shared/lesson.ts';

export class Refusal extends Error {
  status: ContentfulStatusCode;
  code: string;
  constructor(status: ContentfulStatusCode, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** 網頁送來的資料合不合格式。只在這裡轉成 400：我們自己的存檔不合格式是程式這邊的錯。 */
export function checked<T>(schema: z.ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data);
  if (!result.success) throw new Refusal(400, 'invalid', '送來的資料格式不對');
  return result.data;
}

export interface Answer { status: ContentfulStatusCode; error: ApiProblem['error'] }

const LESSON_ERRORS = new Map<number, { status: ContentfulStatusCode; code: string }>([
  [400, { status: 400, code: 'invalid' }], [404, { status: 404, code: 'not_found' }],
  [409, { status: 409, code: 'bad_status' }], [503, { status: 503, code: 'busy' }],
]);
const SOURCE_ERRORS: Record<string, ContentfulStatusCode> = {
  not_found: 404, teacher_unavailable: 409, check_failed: 409, no_teacher: 409, timeout: 409, failed: 409, replaced: 409,
};

/** 做不到的原因是我們知道的：回什麼。程式出錯時 null。 */
export function knownAnswer(e: unknown): Answer | null {
  const answer = (status: ContentfulStatusCode, { code, message, items }: ApiProblem['error']): Answer =>
    ({ status, error: { code, message, ...(items ? { items } : {}) } });
  if (e instanceof Refusal || e instanceof FlowProblem || e instanceof TutorProblem) return answer(e.status, e);
  if (e instanceof UnsupportedLesson) return answer(409, { code: 'unsupported_format', message: e.message });
  if (e instanceof MaterialProblem) return answer(400, e);
  const known = e instanceof LessonError ? LESSON_ERRORS.get(e.status) : undefined;
  if (known && e instanceof LessonError) return answer(known.status, { code: known.code, message: e.message });
  if (e instanceof SourceProblem) return answer(SOURCE_ERRORS[e.code] ?? 400, e);
  return null;
}
/** 程式出錯時回什麼；細節只印在終端機。 */
export const crashAnswer = (e: unknown): Answer => ({
  status: 500,
  error: e instanceof BrokenFile ? { code: 'broken_file', message: '存檔讀不出來，執行 npm start 的終端機裡寫了是哪一個檔' }
    : { code: 'server_error', message: '程式出錯，請再試一次' },
});
