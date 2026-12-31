// 圖交給哪一種的畫法，照 player/figures 的對照表；不認得的只留說明。
import type { Fields } from '../../shared/board/fields.ts';
import type { BoardCommand } from '../../shared/lesson.ts';
import type { Figure, FigureStage, PictureState } from '../figures/figure.ts';
import { FIGURES } from '../figures/index.ts';
import { addCaption, fadeIn } from '../figures/tools.ts';
import type { Drawn, Item } from './item.ts';

export function createFigures(stage: FigureStage) {
  const made = new Map<unknown, Figure>(Object.entries(FIGURES).map(([as, make]) => [as, make(stage)]));
  const figureOf = (cmd: BoardCommand): Figure | undefined => (cmd.do === 'show' ? made.get(cmd.as) : undefined);
  return {
    /** 把圖畫進已經清空的一塊；silent 是不會再播進場動畫。 */
    draw(it: Item, silent: boolean): Drawn {
      const figure = figureOf(it.cmd);
      if (figure) return figure.draw(it, silent);
      addCaption(it, it.cmd.caption);
      return { el: it.el, animate: () => [fadeIn(it, stage.speed())] };
    },
    /** 這條指令的圖能不能逐步講解。 */
    canWalk: (cmd: BoardCommand): boolean => Boolean(figureOf(cmd)?.step),
    step: (it: Item, step: Fields, silent: boolean): Drawn | null => figureOf(it.cmd)?.step?.(it, step, silent) ?? null,
    /** 這句講解被跳過。 */
    skipWalk: (it: Item): void => figureOf(it.cmd)?.finish?.(it),
    /** 重新整理：存檔裡只有整張圖，把它變成講完的樣子。 */
    settleWalk(it: Item): void {
      const figure = figureOf(it.cmd);
      if (figure?.finish) return figure.finish(it);
      if (Array.isArray(it.cmd.walk)) for (const step of it.cmd.walk) figure?.step?.(it, { ...Object(step) }, true);
    },
    clear: (it: Item): void => figureOf(it.cmd)?.clear?.(it),
    setPicture(key: string, state: PictureState, items: Item[]): void {
      for (const figure of made.values()) figure.setPicture?.(key, state, items.filter((it) => figureOf(it.cmd) === figure));
    },
  };
}
