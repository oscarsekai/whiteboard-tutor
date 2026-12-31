// 同一個來源同時只測一次，後來的等同一份結果；等的人都走了才停。
import type { CheckRecord } from '../../shared/schemas/teacher-sources.ts';
import { checkSource, type CheckOptions } from './check.ts';
import type { Sources } from './saved-sources.ts';
import type { StoredSource } from './types.ts';

export function openChecking(root: string, sources: Sources, options: Omit<CheckOptions, 'signal'>) {
  const checking = new Map<string, { sourceId: string; stop: AbortController; waiting: number; done: Promise<CheckRecord | null> }>();
  return {
    isTesting: (sourceId: string): boolean => [...checking.values()].some((job) => job.sourceId === sourceId),
    /** 測一次，不存。中止時，或別人先開始的那次停掉時 null。 */
    async measure(s: StoredSource, signal: AbortSignal): Promise<CheckRecord | null> {
      if (signal.aborted) return null;
      const key = sources.fingerprint(s);
      let job = checking.get(key);
      if (!job) {
        const stop = new AbortController();
        const done = checkSource(root, sources, s, { ...options, signal: stop.signal }).finally(() => checking.delete(key));
        job = { sourceId: s.id, stop, waiting: 0, done };
        checking.set(key, job);
      }
      job.waiting += 1;
      try {
        return await Promise.race([job.done, new Promise<null>((r) => signal.addEventListener('abort', () => r(null), { once: true }))]);
      } finally {
        job.waiting -= 1;
        if (signal.aborted && !job.waiting) {
          job.stop.abort();
          await job.done.catch(() => {}); // 程序真的結束才算停掉；結果已經沒有人要
        }
      }
    },
    /** 等正在測的都結束。 */
    async settled(): Promise<void> {
      await Promise.allSettled([...checking.values()].map((job) => job.done));
    },
  };
}
