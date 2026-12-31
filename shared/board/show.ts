// 圖（show）的檢查：每種圖都一樣的部分，其他照對照表交給那一種圖。只有純函式：沒有副作用、不丟錯。
import type { Fields } from './fields.ts';
import type { FigureContext, SentBefore } from './figures/figure.ts';
import { FIGURES } from './figures/index.ts';

/** 每一種圖的名稱，就是 as 能填的。 */
export const FIGURE_NAMES = Object.keys(FIGURES);
const namesWith = (what: 'walk' | 'placeholder' | 'replacesPlaceholder'): string[] => FIGURE_NAMES.filter((as) => FIGURES[as][what]);
/** 能換掉占位的。 */
const REPLACEMENTS = [...namesWith('placeholder'), ...namesWith('replacesPlaceholder')];
/** 能換掉占位的有哪幾種，寫在錯誤文字裡。 */
export const REPLACEMENTS_TEXT = REPLACEMENTS.join(' 或 ');

/** 一條 show 自己的欄位，as 已經確定是其中一種；id、board、title 跟 note 一起檢查。 */
export function showProblems(c: Fields & { as: string }, context: FigureContext): string[] {
  const figure = FIGURES[c.as];
  if (c.soon !== undefined) {
    if (c.soon === true && figure.placeholder) return figure.placeholder(c, context);
    return [`soon 只能是 true，而且只能用在 as 是 ${namesWith('placeholder').join(' 或 ')} 的圖`];
  }
  const p: string[] = [];
  if (c.place !== undefined) p.push('show 不能帶 place：圖固定放在圖那一欄，place 只給 note 用');
  if (context.prev?.placeholder && !REPLACEMENTS.includes(c.as)) p.push(`${c.id} 是占位，只能換成 ${REPLACEMENTS_TEXT}`);
  if (c.caption !== undefined && typeof c.caption !== 'string') p.push('caption 要是字串');
  if (c.walk !== undefined) {
    p.push(...(figure.walk ? figure.walk(c, context) : [`walk 只能用在 as 是 ${namesWith('walk').join(' 或 ')} 的圖`]));
  }
  return [...p, ...figure.problems(c, context)];
}

/** 這條是不是這種圖。 */
export const isFigure = (as: string) => (c: Fields | null): c is Fields => c?.do === 'show' && c.as === as;

/** 這次要送的 cmds 裡，哪幾種圖超過數量或不能用，照對照表的順序；history 是以前送過的全部指令。 */
export function quotaProblems(cmds: (Fields | null)[], { history, turn, hasImageKey }: SentBefore): { as: string; problems: string[] }[] {
  return FIGURE_NAMES.flatMap((as) => {
    const incoming = cmds.filter(isFigure(as));
    const { quota } = FIGURES[as];
    if (!quota || !incoming.length) return [];
    const { perTurn, perLesson } = quota;
    const sent = history.filter(isFigure(as));
    return [{ as, problems: quota.problems(incoming, { history: sent, turn, hasImageKey, perTurn, perLesson }) }];
  });
}
