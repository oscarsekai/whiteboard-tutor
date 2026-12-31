// 執行一次的時間：多久沒有輸出就顯示還在等、多久就停掉、這一步總共最多多久。
import type { Times } from '../settings.ts';

export type RunTimes = Pick<Times, 'stall' | 'quiet' | 'prepare' | 'turn'>;
/** quiet：太久沒有輸出；slow：寫太久。 */
export type TimedOut = 'quiet' | 'slow';

export interface ClockOptions {
  times: RunTimes;
  /** 從備課開始的，時間算到第一條指令出現為止，中間寫好教案不重新起算。 */
  preparing: boolean;
  /** 太久沒有動靜，或又有動靜了。 */
  stalled(yes: boolean): void;
  /** 已經停掉的不再算逾時：原因是學習者按的，不是太久。 */
  signal: AbortSignal;
  /** 到上限了。 */
  stop(): void;
}

export function openClock({ times, preparing, stalled, signal, stop }: ClockOptions) {
  let lastOutput = Date.now();
  let since = Date.now();
  let allowance = preparing ? times.prepare : times.turn;
  let waiting = false;
  let pausedAt: number | null = null;
  let timedOut: TimedOut | null = null;
  const timer = setInterval(() => {
    const quiet = Date.now() - lastOutput;
    if (!waiting && quiet >= times.stall) {
      waiting = true;
      stalled(true);
    }
    const slow = pausedAt === null && Date.now() - since >= allowance;
    const reason = quiet >= times.quiet ? 'quiet' : slow ? 'slow' : null;
    if (!reason || signal.aborted) return;
    timedOut = reason;
    stop();
  }, Math.min(1000, times.stall / 4));

  return {
    timedOut: (): TimedOut | null => timedOut,
    /** 有輸出了。 */
    alive(): void {
      lastOutput = Date.now();
      if (!waiting) return;
      waiting = false;
      stalled(false);
    },
    /** 檢查 AI 有自己的時間上限，不算進備課或回合。 */
    pause(): void { pausedAt = Date.now(); },
    resume(): void {
      if (pausedAt !== null) since += Date.now() - pausedAt;
      pausedAt = null;
    },
    /** 備課結束，從這時起算這一回合的時間。 */
    turnBegan(): void {
      since = Date.now();
      allowance = times.turn;
    },
    close(): void { clearInterval(timer); },
  };
}
export type Clock = ReturnType<typeof openClock>;
