/** 做不到的原因；code 給網頁對固定文字，items 是相關的教材。 */
export class FlowProblem extends Error {
  status: 400 | 404 | 409;
  code: string;
  items?: { name: string; reason: string; id?: string }[];
  constructor(status: 400 | 404 | 409, code: string, message: string, items?: FlowProblem['items']) {
    super(message);
    this.status = status;
    this.code = code;
    this.items = items;
  }
}
