// 檢查互動圖的程式語法，交給白板指令的規則用。
import vm from 'node:vm';

/** 只檢查語法，不執行；合格回傳 null。副作用：無。 */
export function syntaxProblem(code: string): string | null {
  try {
    new vm.Script(code, { filename: 'script' });
    return null;
  } catch (e) {
    if (!(e instanceof Error)) throw e;
    const line = /^script:(\d+)/.exec(e.stack ?? '')?.[1];
    return `${line ? `第 ${line} 行 ` : ''}${e.message}`;
  }
}
