// 畫在白板上的一塊，與畫上去之後要交給播放順序的東西。
import type { BoardElement } from '../../shared/board/board.ts';
import type { Fields } from '../../shared/board/fields.ts';
import type { BoardCommand, Target } from '../../shared/lesson.ts';
import type { Motion } from '../dom.ts';
import type { Report } from '../view/frame/index.ts';

/** 按了互動圖的「問老師」：那張圖是什麼、現在的數值、是不是還是那張互動圖。 */
export interface Question { target(): Target; current(): Report; alive(): boolean }
/** 圈起來的一段字；layout 照文字現在的位置重畫。 */
export interface Circle { layout(): void }

export interface Item {
  el: HTMLElement;
  /** 畫它的那條指令。 */
  cmd: BoardCommand;
  /** 解析好的板書；圖沒有。 */
  root: BoardElement | null;
  circles: Circle[];
}

/** later：逐步講解還沒講到的那幾步，就是 walk 的那幾項；ms：正在講的那句多長，沒有在講是 null。 */
export interface Pacing { later: Fields[]; ms: number | null }
/** 畫上去的結果：marks 是被標的字；ready 是手繪版換好了，換好之前那塊先藏著；animate 開始進場動畫。 */
export interface Drawn { el: HTMLElement; marks?: Element[]; ready?: Promise<void>; animate(pacing: Pacing): Motion[] }
