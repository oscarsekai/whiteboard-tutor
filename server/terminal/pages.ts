// 終端機用的網頁：這一版還沒打包就先打包，等的時候不印東西。
import { LessonError } from '../library/errors.ts';
import { rootDir } from '../library/preferences.ts';
import { builtPages } from '../page/build.ts';
import { openPages, type Pages } from '../page/page.ts';
import { sourceVersion } from '../page/source.ts';

/** 做不成時丟 LessonError，說明原因。要先做完其他檢查才叫，原本的錯誤才不會被蓋過。 */
export async function terminalPages(): Promise<Pages> {
  try {
    const { board } = await builtPages({ version: await sourceVersion(), dataRoot: rootDir() });
    return openPages(board);
  } catch (e) {
    throw new LessonError(`白板頁沒辦法準備：${e instanceof Error ? e.message : e}`);
  }
}
