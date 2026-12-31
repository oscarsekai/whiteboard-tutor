// 一種圖的畫法要寫哪些東西。跳過、暫停、還原、重畫前的收拾由播放器統一做，一種圖只管自己怎麼畫、怎麼動。
import type { Fields } from '../../shared/board/fields.ts';
import type { BoardCommand, Language, Target } from '../../shared/lesson.ts';
import type { Drawn, Item, Question } from '../ink/item.ts';
import type { LessonWords } from '../texts.ts';
import type { FrameWheel } from '../view/frame/index.ts';

/** 一張插圖的狀態：pending、ready、failed；src 是 server 的網址或內嵌的 data URI。 */
export interface PictureState { status: string; src: string | null }

/** 每一種圖都拿得到的；用不到就不用。 */
export interface FigureStage {
  language: Language; words: LessonWords;
  /** 上課中；複習包是 false。 */
  live: boolean;
  /** 複習包這一頁的 nonce。 */
  frameNonce?: string;
  /** 一開始就知道的插圖。 */
  pictures?: Record<string, PictureState>;
  /** 學習者選的速度倍數。 */
  speed(): number;
  targetOf(cmd: BoardCommand): Target;
  /** 有一塊變成互動圖。 */
  onWidget(): void;
  /** 學習者在互動圖裡按下、滑鼠移進去、捲動；白板區收不到這些。 */
  onWidgetTouch(): void;
  onWidgetEnter(): void;
  onWidgetWheel(frame: HTMLElement, e: FrameWheel): void;
  /** 按了互動圖的「問老師」。 */
  onQuestion(question: Question): void;
  /** 那張圖的數值變了，或不再是互動圖。 */
  onQuestionChange(question: Question): void;
}

/** 一種圖的畫法。內容不合格時少畫一點，不丟錯。放 SVG 一律用 tools.ts 的 putSvg、putDiagram，它們會先清理。 */
export interface Figure {
  /** 畫進已經清空的一塊，並說明怎麼進場；silent 是不會再播進場動畫。 */
  draw(it: Item, silent: boolean): Drawn;
  /**
   * 逐步講解的下一步，step 是 walk 的那一項；有這一個的才會逐步講解。沒東西可動時 null。
   * silent 時直接到這一步做完的樣子：按「全部顯示」時，還沒講到的每一步都這樣套上去。
   */
  step?(it: Item, step: Fields, silent: boolean): Drawn | null;
  /**
   * 直接到最後一步的樣子：重新整理、這句講解被跳過時用。
   * 沒有這一個的，重新整理時播放器把每一步直接套上去；講解被跳過時照樣一步一步動。
   */
  finish?(it: Item): void;
  /** 這一塊要重畫或整個拿掉了：停掉還在跑的東西。同一塊可能叫很多次。 */
  clear?(it: Item): void;
  /** 有一張插圖的狀態變了；items 是白板上的這種圖。 */
  setPicture?(key: string, state: PictureState, items: Item[]): void;
}
/** 每個播放器各做一份，要記的狀態放在裡面。 */
export type MakeFigure = (stage: FigureStage) => Figure;
