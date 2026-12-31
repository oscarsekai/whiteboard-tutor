// 正在寫的課用的來源。中途刪掉時，那一回合照樣用它寫完。
import type { LessonTeacher } from '../../shared/lesson.ts';
import type { CheckRecord } from '../../shared/schemas/teacher-sources.ts';
import { fingerprint } from './fingerprint.ts';
import type { Sources } from './saved-sources.ts';
import type { StoredSource } from './types.ts';

export function openHeld(sources: Sources) {
  /** records 是測過的結果，照設定的摘要找。 */
  const held = new Map<string, { source: StoredSource; lessons: number; records: Map<string, CheckRecord> }>();
  return {
    /** 這堂課的來源加上它自己記的模型；刪掉了、也沒有課在寫時 undefined。 */
    find(t: LessonTeacher): StoredSource | undefined {
      const kept = held.get(t.sourceId);
      return sources.forLesson(t) ?? (kept && { ...kept.source, model: t.model, effort: t.effort });
    },
    /** 已經測過、設定也沒變的結果。 */
    checkOf(s: StoredSource): CheckRecord | null {
      const kept = held.get(s.id);
      const record = sources.check(s) ?? kept?.records.get(fingerprint(s)) ?? null;
      if (record) kept?.records.set(record.fingerprint, record);
      return record;
    },
    /** 剛測完的結果：存進設定檔，刪掉的來源只在這裡記著。 */
    saveCheck(s: StoredSource, record: CheckRecord): void {
      sources.saveCheck(s, record);
      held.get(s.id)?.records.set(record.fingerprint, record);
    },
    /** 這堂課要開始寫了：到呼叫回傳的函式之前，來源刪掉也還用得到。 */
    hold(t: LessonTeacher): () => void {
      const source = sources.forLesson(t);
      if (!source) return () => {};
      const kept = held.get(t.sourceId) ?? { source, lessons: 0, records: new Map() };
      kept.source = source;
      kept.lessons += 1;
      held.set(t.sourceId, kept);
      return () => {
        kept.lessons -= 1;
        if (!kept.lessons) held.delete(t.sourceId);
      };
    },
  };
}
