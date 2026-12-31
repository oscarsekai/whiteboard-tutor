import type { PlaceProblem } from '../../shared/teacher-options.ts';

/** 來源存不了、選不了的原因，code 給網頁對固定文字。 */
export class SourceProblem extends Error {
  code: string;
  /** 哪個資料夾或程式不能用；reason 是 PlaceProblem。 */
  items?: { name: string; reason: PlaceProblem }[];
  constructor(code: string, message: string, items?: SourceProblem['items']) {
    super(message);
    this.code = code;
    this.items = items;
  }
}
