// 每次叫 AI 之前確認它測過，而且之後沒有變；途中更新過的程式要重測。
import { TeacherFailure, type Teachers } from '../../teacher/index.ts';
import type { LessonTeacher } from '../../../shared/lesson.ts';

/** 這些原因已經說清楚了，直接拿來用。 */
const SELF_EXPLAINED = ['login', 'quota', 'model', 'network'] as const;

export interface CheckBefore {
  ai: Pick<Teachers, 'checked' | 'check' | 'failure'>;
  teacher: LessonTeacher;
  signal: AbortSignal;
  /** 要測了。 */
  started(): void;
  /** 測試有自己的時間上限，途中不算沒有動靜。 */
  alive(): void;
}

/** 沒測過就當場測；沒通過時丟 TeacherFailure。回傳有沒有測。 */
export async function ensureChecked({ ai, teacher, signal, started, alive }: CheckBefore): Promise<boolean> {
  // 上次沒過的也重測：登入、額度這類原因排除之後，設定並沒有變
  if (ai.checked(teacher)?.ok) return false;
  started();
  let record: Awaited<ReturnType<typeof ai.check>> = null;
  while (!record && !signal.aborted) {
    const beat = setInterval(alive, 1000);
    try {
      record = await ai.check(teacher, signal);
    } finally {
      clearInterval(beat);
    }
  }
  if (signal.aborted || !record || record.ok) return true;
  // 啟動失敗通常有更具體的原因（沒登入、額度用完）
  const bad = record.items.find((i) => !i.ok && i.id !== 'vision');
  const code = SELF_EXPLAINED.find((c) => c === bad?.code);
  throw code ? new TeacherFailure(code, bad?.detail) : new TeacherFailure('check_failed', ai.failure(teacher) ?? '');
}
