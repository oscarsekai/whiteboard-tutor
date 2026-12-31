// 試講：照一個口吻把固定的一件事講一次。整個首頁一次只有一個，再按一次會停掉前一個。
import type { LessonTeacher } from '../../shared/lesson.ts';
import type { CheckRecord } from '../../shared/schemas/teacher-sources.ts';
import { TUTOR_LIMITS } from '../../shared/rules.ts';
import { checkProblem } from '../../shared/teacher-options.ts';
import type { Runner } from './check.ts';
import { voicePrompt, type Voice } from './prompt.ts';
import { failureText } from './saved-sources.ts';
import { SourceProblem } from './source-problem.ts';
import { TeacherFailure, type StoredSource } from './types.ts';

/** 原因已經說清楚的，不再附程式最後的訊息。 */
const SELF_EXPLAINED = ['login', 'quota', 'model', 'network'];
/** 試講到一半失敗的原因，給學習者看的。 */
const whyFailed = (s: StoredSource, { code, detail }: TeacherFailure): string =>
  [checkProblem(s.kind, code), SELF_EXPLAINED.includes(code) ? '' : detail].filter(Boolean).join('\n');

interface Needs {
  run: Runner;
  find(t: LessonTeacher): StoredSource | undefined;
  unavailable(s: StoredSource): Promise<string | null>;
  checkOf(s: StoredSource): CheckRecord | null;
  /** 測一次並存起來；別人先開始的那次停掉時 null。 */
  check(t: LessonTeacher, signal: AbortSignal): Promise<CheckRecord | null>;
  closing: AbortSignal;
  /** 最多講多久，不含檢查。 */
  voiceMs: number;
}

export function openVoices({ run, find, unavailable, checkOf, check, closing, voiceMs }: Needs) {
  /** 正在試講的那一個。 */
  let trying: AbortController | null = null;
  /** 沒測過的先檢查。做不到時丟 SourceProblem：no_teacher、check_failed、timeout、failed、replaced。 */
  return async (voice: Voice, teacher: LessonTeacher | null, signal: AbortSignal): Promise<string> => {
    trying?.abort();
    const mine = new AbortController();
    trying = mine;
    const stop = AbortSignal.any([signal, mine.signal, closing]);
    const stopped = () => (mine.signal.aborted ? new SourceProblem('replaced', '換成別的試講了') : new SourceProblem('failed', '試講停掉了'));
    const s = teacher && find(teacher);
    try {
      const reason = s ? await unavailable(s) : '還沒有可以用的 AI';
      if (!s || reason) throw new SourceProblem('no_teacher', reason ?? '');
      let record = checkOf(s);
      while (!record?.ok && !stop.aborted) {
        record = await check(teacher, stop);
        if (record && !record.ok) throw new SourceProblem('check_failed', failureText(record));
      }
      if (stop.aborted) throw stopped();
      const limit = AbortSignal.timeout(voiceMs);
      let text = '';
      for await (const e of run(s, { prompt: voicePrompt(voice), images: [] }, AbortSignal.any([stop, limit]))) {
        if (e.type === 'text') text += e.text;
      }
      if (stop.aborted) throw stopped();
      if (limit.aborted) throw new SourceProblem('timeout', '等太久，沒有講完');
      const said = Array.from(text.trim()).slice(0, TUTOR_LIMITS.sample).join('');
      if (!said) throw new SourceProblem('failed', '它沒有回答');
      return said;
    } catch (e) {
      if (!s || !(e instanceof TeacherFailure)) throw e;
      throw stop.aborted ? stopped() : new SourceProblem('failed', whyFailed(s, e));
    } finally {
      if (trying === mine) trying = null;
    }
  };
}
