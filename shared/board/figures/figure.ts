// 一種圖的檢查要寫哪些東西，以及幾種圖共用的檢查。只有純函式：沒有副作用、不丟錯，問題用文字回傳。
import { fieldsOf, wordsProblems, type Fields, type WordLimits } from '../fields.ts';

/** 只檢查一段程式的語法，不執行；合格回傳 null。要用 Node 的功能，所以由外面傳進來。 */
export type SyntaxProblem = (code: string) => string | null;

/** 已經送過什麼。 */
export interface SentBefore {
  /** 排在前面的指令，turn 是現在這回合。 */
  history: Fields[]; turn: number;
  /** 讀得到生圖 key。 */
  hasImageKey: boolean;
}
/** 檢查時看得到的東西；每一種圖都收得到，用不到就不用。history 是全部指令。 */
export interface FigureContext extends SentBefore {
  /** 同一個 id 之前的樣子；沒出現過是 undefined。 */
  prev: { placeholder: boolean } | undefined;
  /** 是不是回合的前段。 */
  part: boolean;
  limits: WordLimits;
  syntaxProblem: SyntaxProblem;
}

/** 一種圖的檢查。id、board、title、caption、place 每種圖都一樣，不用自己查。 */
export interface FigureCheck {
  /** 這種圖自己的內容。 */
  problems(c: Fields, context: FigureContext): string[];
  /** 檢查 walk；有這一個的才能逐步講解。 */
  walk?(c: Fields, context: FigureContext): string[];
  /** 檢查占位（soon）；有這一個的才能先送占位。現在只有互動圖：換上與收掉占位的地方認的是 interactive.ts 的 isPlaceholder。 */
  placeholder?(c: Fields, context: FigureContext): string[];
  /** 自己不能送占位，但可以換掉別種圖的占位。 */
  replacesPlaceholder?: true;
  /** 有數量上限的才有。 */
  quota?: Quota;
}
/** 每回合、每堂課最多幾個。 */
export interface Limits { perTurn: number; perLesson: number }
/** 一種圖的數量上限，以及怎麼算超過。 */
export interface Quota extends Limits {
  /** 加上這次要送的 incoming（至少一條）之後，有沒有超過上限；history 只有這種圖以前送過的。 */
  problems(incoming: Fields[], context: SentBefore & Limits): string[];
}

/** walk 的每一項：shape 是該有的樣子，own 檢查這種圖自己的欄位，at 是「walk 第幾項」。 */
export function stepProblems(
  walk: unknown[], shape: string, limits: WordLimits, own: (step: Fields, at: string) => string[],
): string[] {
  return walk.flatMap((step, i) => {
    const at = `walk 第 ${i + 1} 項`;
    const s = fieldsOf(step);
    return s ? [...own(s, at), ...wordsProblems(at, s.words, limits)] : [`${at}要是 ${shape}`];
  });
}
