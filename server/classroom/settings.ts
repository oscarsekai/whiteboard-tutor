// 上課流程的時間限制。測試用 WHITEBOARD_TUTOR_TIMES 調短，例如 `stall=500,quiet=1500`（毫秒）。

export interface Times {
  /** 多久沒有輸出就顯示還在等。 */
  stall: number;
  /** 多久沒有輸出就自動停掉。 */
  quiet: number;
  /** 備課最長多久。 */
  prepare: number;
  /** 一回合或收尾最長多久。 */
  turn: number;
  /** 測試老師的一項最長多久。 */
  check: number;
  /** 問一家有哪些模型，最多等多久。 */
  models: number;
  /** 試講的一句最多講多久。 */
  voice: number;
  /** 沒開課的教材留多久。 */
  material: number;
}

const DEFAULTS: Times = {
  stall: 90_000, quiet: 300_000, prepare: 900_000, turn: 600_000, check: 120_000, models: 15_000, voice: 60_000, material: 86_400_000,
};
const NAMES = ['stall', 'quiet', 'prepare', 'turn', 'check', 'models', 'voice', 'material'] as const;

export function readTimes(): Times {
  const times = { ...DEFAULTS };
  for (const item of (process.env.WHITEBOARD_TUTOR_TIMES ?? '').split(',')) {
    const [name, value] = item.split('=');
    const key = NAMES.find((n) => n === name);
    if (key && Number(value) > 0) times[key] = Number(value);
  }
  return times;
}
