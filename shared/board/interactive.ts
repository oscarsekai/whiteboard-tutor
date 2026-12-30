// 互動圖：送出時的檢查、`POST /event` 與播放器共用的規則。
// 只有常數與純函式：沒有副作用、不丟錯；檢查類的函式用回傳的原因字串表示不合格。
import { nonEmpty } from '../rules.ts';

type Command = { [field: string]: unknown };

/** 各種上限：長度算字元、height 是畫布像素的範圍、perTurn 與 perLesson 算不同的 id。 */
export const INTERACTIVE = {
  htmlMax: 20_000, height: [240, 480], stepsMax: 4, valuesMax: 2000, stateMax: 200, perTurn: 1, perLesson: 3,
};

/** 白板頁的隔離框放在本機 server 的這個位置。 */
export const FRAME_PATH = '/frame';

/** 字元數（含空白）；跟 charCount 的「字數」不同。 */
const codePoints = (s: string): number => Array.from(s).length;

/** 是不是互動圖指令，占位也算。 */
export const isInteractive = (cmd: Command | null | undefined): boolean => cmd?.do === 'show' && cmd.as === 'play';

/** 是不是互動圖還沒好時的占位（前段先送、後段換上）。 */
export const isPlaceholder = (cmd: Command | null | undefined): boolean => isInteractive(cmd) && cmd?.soon === true;

/** 互動圖的數值哪裡不合格；合格回傳 null。walk 的 set、隔離框的回報、事件的 values 都用這一套。 */
export function valuesProblem(values: unknown): string | null {
  const proto: unknown = values && typeof values === 'object' ? Object.getPrototypeOf(values) : undefined;
  if (!values || typeof values !== 'object' || (proto !== Object.prototype && proto !== null)) return '要是一個物件，例如 {"threshold": 6}';
  const list: unknown[] = Object.values(values);
  if (!list.length) return '至少要有一項數值';
  if (!list.every((v) => typeof v === 'string' || typeof v === 'boolean' || Number.isFinite(v))) return '每一項只能是數字、字串或布林值';
  const size = codePoints(JSON.stringify(values));
  if (size > INTERACTIVE.valuesMax) return `轉成 JSON 最多 ${INTERACTIVE.valuesMax} 個字元（${size} 個）`;
  return null;
}

/** 狀態句哪裡不合格；合格回傳 null。長度算去掉頭尾空白之後的。 */
export function stateProblem(state: unknown): string | null {
  if (!nonEmpty(state)) return '要是非空字串';
  const size = codePoints(state.trim());
  return size > INTERACTIVE.stateMax ? `最多 ${INTERACTIVE.stateMax} 個字元（${size} 個）` : null;
}

/** 老師的最後位置：把每一步的 set 依序累加。沒有 walk 時是空物件。 */
export const lastPosition = (walk: unknown): Record<string, unknown> =>
  Object.assign({}, ...(Array.isArray(walk) ? walk : []).map((s: { set?: object } | null) => s?.set));

/** 指令紀錄裡，這塊白板上的這張圖現在是不是互動圖（占位、已改寫成別種圖都不是）。 */
export function isLiveInteractive(commands: Command[], { board, id }: { board: string; id: string }): boolean {
  const cmd = commands.findLast((c) => c.id === id && (c.do === 'show' || c.do === 'note'));
  return isInteractive(cmd) && !isPlaceholder(cmd) && cmd?.board === board;
}

/** 拿掉占位（複習包用）。占位帶著白板第一次出現的標題時，標題交給那塊白板的下一條指令。 */
export function withoutPlaceholders<T extends Command>(commands: T[]): T[] {
  const titles = new Map<unknown, unknown>();
  const out: T[] = [];
  for (const c of commands) {
    if (isPlaceholder(c)) {
      if (c.title !== undefined) titles.set(c.board, c.title);
    } else if (titles.has(c.board)) {
      out.push({ ...c, title: titles.get(c.board) });
      titles.delete(c.board);
    } else out.push(c);
  }
  return out;
}
