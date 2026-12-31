// 四種圖的畫法，一種一個資料夾。加一種圖：在這裡和 shared/board/figures/index.ts 各補一項，順序要一樣。
// 引用的順序也照這樣：每一種圖自己的樣式照這個順序進來。
import type { MakeFigure } from './figure.ts';
import { sketch } from './sketch/index.ts';
import { plot } from './plot/index.ts';
import { picture } from './picture/index.ts';
import { play } from './play/index.ts';

/** 名稱就是指令的 as。 */
export const FIGURES: Record<string, MakeFigure> = { sketch, plot, picture, play };
