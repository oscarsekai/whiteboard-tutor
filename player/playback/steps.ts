// 一條指令拆成播放的步驟，以及怎麼分類。
import type { BoardCommand } from '../../shared/lesson.ts';

// 在白板上放東西或做記號的指令：鏡頭跟著它走
const BOARD_ACTIONS = ['note', 'show', 'mark'];
export const onBoard = (cmd: BoardCommand): boolean => BOARD_ACTIONS.includes(cmd.do);
/** 會改到白板的，包含逐步講解的一步。 */
export const changesBoard = (cmd: BoardCommand): boolean => onBoard(cmd) || cmd.do === 'step';

/**
 * 帶 walk 的圖展開成「放上圖、說一句、動一步、說下一句…」，講解與動作照一般的兩條線走。
 * 怎麼動由那種圖決定，step 是 walk 的那一項；explains 是這句在講哪張圖。這兩種只存在播放當下，不寫進存檔。
 */
export function expandWalk(cmd: BoardCommand, canWalk: (cmd: BoardCommand) => boolean): BoardCommand[] {
  if (!Array.isArray(cmd.walk) || !canWalk(cmd)) return [cmd];
  const { id, turn, n, closing } = cmd;
  return [cmd, ...cmd.walk.flatMap((s) => [
    { do: 'say', words: String(s?.words ?? ''), turn, n, closing, explains: id },
    { do: 'step', id, step: s, turn, n, closing },
  ])];
}
