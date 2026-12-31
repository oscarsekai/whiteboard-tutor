// 正在播的一件事：它的動畫與停留可以一起暫停、立刻做完。
import type { Motion } from '../dom.ts';

export interface Run {
  /** 已經被跳過，之後加進來的也要立刻做完。 */
  instant: boolean;
  motions: Set<Motion>;
  /** 還在停留的，叫了就結束。 */
  wakers: Set<() => void>;
}
export const newRun = (): Run => ({ instant: false, motions: new Set(), wakers: new Set() });

/** 立刻做完。 */
export function finishRun(run: Run): void {
  run.instant = true;
  for (const m of run.motions) {
    try {
      m.finish();
    } catch {
      // 已經結束的動畫
    }
  }
  for (const wake of [...run.wakers]) wake();
}

/** 停留 ms 毫秒；held() 是 true 時不倒數，被跳過時立刻結束。 */
export function dwell(run: Run, ms: number, held: () => boolean): Promise<void> {
  if (run.instant) return Promise.resolve();
  return new Promise((resolve) => {
    let left = ms;
    let last = performance.now();
    const done = (): void => {
      clearInterval(timer);
      run.wakers.delete(done);
      resolve();
    };
    const timer = setInterval(() => {
      const now = performance.now();
      if (!held()) left -= now - last;
      last = now;
      if (left <= 0) done();
    }, 15);
    run.wakers.add(done);
  });
}
