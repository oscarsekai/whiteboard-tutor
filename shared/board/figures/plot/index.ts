// 函數圖的檢查。算式與座標前後端都要用，在 shared/board/plot。
import { graphProblems } from '../../plot/graph.ts';
import type { FigureCheck } from '../figure.ts';

/** 函數圖怎麼檢查。副作用：無。 */
export const plot: FigureCheck = { problems: (c) => graphProblems(c.plot) };
