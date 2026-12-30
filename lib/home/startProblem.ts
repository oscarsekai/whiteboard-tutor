/** 啟動不了、而且學習者自己能處理的原因：message 是中文，english 是同一句的英文，由 bin/home.cjs 印出來。 */
export class StartProblem extends Error {
  english: string;
  constructor(message: string, english: string) {
    super(message);
    this.english = english;
  }
}
