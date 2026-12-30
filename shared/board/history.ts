// 從指令紀錄與事件看出一堂課上到哪裡。只有純函式：沒有副作用、不丟錯。
import type { BoardCommand } from '../lesson.ts';

type Placed = Pick<BoardCommand, 'turn'>;
type Named = { name: string };

/** 最新是第幾回合；還沒上是 0。 */
export const latestTurn = (commands: Placed[]): number => commands.reduce((m, c) => Math.max(m, c.turn), 0);

/** 只送了前段（`turn --part`）、還沒以 ask 收尾的回合；沒有就是 0。 */
export function openTurn(commands: BoardCommand[]): number {
  const latest = latestTurn(commands);
  const closed = commands.some((c) => c.turn === latest && (c.closing || c.do === 'ask'));
  return latest && !closed ? latest : 0;
}

/** 這次送的是第幾回合：接著還沒收尾的那一回合，或開新的。 */
export const turnFor = (commands: BoardCommand[], final: boolean): number =>
  (!final && openTurn(commands)) || latestTurn(commands) + 1;

/** 這一回合的下一條是第幾條，從 0 開始。 */
export const nextInTurn = (commands: BoardCommand[], turn: number): number =>
  Math.max(-1, ...commands.filter((c) => c.turn === turn).map((c) => c.n)) + 1;

/** 現在是不是下課了；下課後可以從網頁再繼續上。 */
export const hasEnded = (events: Named[]): boolean =>
  events.findLast((e) => e.name === 'lesson_ended' || e.name === 'lesson_reopened')?.name === 'lesson_ended';

/** 下課之後從網頁再繼續上，還沒再下課；這時的複習包是上一次的。 */
export const isReopened = (events: Named[]): boolean => !hasEnded(events) && events.some((e) => e.name === 'lesson_reopened');
