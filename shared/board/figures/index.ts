// 四種圖的檢查，一種一個資料夾。加一種圖：在這裡和 player/figures/index.ts 各補一項，順序要一樣。
import type { FigureCheck } from './figure.ts';
import { picture } from './picture/index.ts';
import { play } from './play/index.ts';
import { plot } from './plot/index.ts';
import { sketch } from './sketch/index.ts';

/** 名稱就是指令的 as；順序會出現在錯誤文字裡。 */
export const FIGURES: Record<string, FigureCheck> = { sketch, plot, picture, play };
