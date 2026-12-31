// 寫入課程資料夾的方式。要先查什麼、怎麼拿寫入鎖都在這裡，別的模組不碰。
// 網頁寫入在 index.ts 的 write，因為要先讀出整堂課的狀態。
import path from 'node:path';
import { terminalGuard } from '../../shared/schemas/home-record.ts';
import { webWriting } from '../../shared/status.ts';
import { readSaved } from '../files/index.ts';
import { LockBusy, withLock, withLockSync } from '../files/lock.ts';
import { pidAlive } from '../files/process.ts';
import { LessonError } from './errors.ts';
import { FILES } from './names.ts';
import { lessonDir, writerFor, type LessonWriter } from './store.ts';

/** 換成給使用者看的錯誤。 */
export function asLessonError(e: unknown): unknown {
  return e instanceof LockBusy ? new LessonError(e.message, { status: 503 }) : e;
}

/** 課已經被網頁接手，或網頁那邊正在寫時丟錯。 */
function assertTerminalMayWrite(dir: string): void {
  const home = readSaved(path.join(dir, FILES.home), (text) => terminalGuard.safeParse(JSON.parse(text)).data);
  if (!home) return;
  if (home.takenOver) throw new LessonError('這堂課已經被網頁接手，請在首頁繼續上課', { status: 409 });
  if (home.phase && webWriting(home.phase) && pidAlive(home.writerPid)) {
    throw new LessonError('網頁那邊的老師正在寫這堂課，等它寫完再試', { status: 409 });
  }
}

/** 終端機要改的那堂課：確認是白板課資料夾，而且現在可以寫。先查一次，不用等讀完輸入才說不行。 */
export function terminalLesson(dir: string | undefined): string {
  const abs = lessonDir(dir);
  assertTerminalMayWrite(abs);
  return abs;
}

const guarded = <T>(dir: string, act: (w: LessonWriter) => T) => (): T => {
  assertTerminalMayWrite(dir); // 拿到鎖之後才看，中間不會有人插進來
  return act(writerFor(dir));
};

/** 終端機寫入，給子命令用：等的時候卡住整個程序。拿不到鎖、網頁接手或正在寫時丟 LessonError。 */
export function terminalWriteSync<T>(dir: string, act: (w: LessonWriter) => T): T {
  try {
    return withLockSync(dir, guarded(dir, act));
  } catch (e) {
    throw asLessonError(e);
  }
}

/** 終端機寫入，給白板 server 用：網頁接手之後，還開著的白板頁也寫不進來。 */
export async function terminalWrite<T>(dir: string, act: (w: LessonWriter) => T): Promise<T> {
  try {
    return await withLock(dir, guarded(dir, act));
  } catch (e) {
    throw asLessonError(e);
  }
}
