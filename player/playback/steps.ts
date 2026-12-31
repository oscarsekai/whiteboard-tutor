// 一條指令拆成播放的步驟，以及怎麼分類。
import { isInteractive } from '../../shared/board/interactive.ts';
import type { BoardCommand } from '../../shared/lesson.ts';

// 在白板上放東西或做記號的指令：鏡頭跟著它走
const BOARD_ACTIONS = ['note', 'show', 'mark'];
export const onBoard = (cmd: BoardCommand): boolean => BOARD_ACTIONS.includes(cmd.do);
/** 會改到白板的，包含只畫一層、只操作互動圖。 */
export const changesBoard = (cmd: BoardCommand): boolean => onBoard(cmd) || cmd.do === 'reveal' || cmd.do === 'adjust';

/** 帶 walk 的圖展開成「放上圖、說一句、畫那一層（或操作互動圖）、說下一句…」，講解與動作照一般的兩條線走。 */
export function expandWalk(cmd: BoardCommand): BoardCommand[] {
  if (cmd.do !== 'show' || !Array.isArray(cmd.walk) || (cmd.as !== 'sketch' && cmd.as !== 'play')) return [cmd];
  const { id, turn, n, closing } = cmd;
  const operates = isInteractive(cmd) ? id : undefined;
  return [cmd, ...cmd.walk.flatMap((s) => [
    { do: 'say', words: String(s?.words ?? ''), turn, n, closing, operates },
    operates ? { do: 'adjust', id, set: s?.set ?? {}, turn, n, closing } : { do: 'reveal', id, layer: s?.layer, turn, n, closing },
  ])];
}
