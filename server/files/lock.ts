// 寫入鎖：防止兩個程式同時改同一個資料夾，用在課程資料夾與首頁啟動時的登記。跟限制老師的檔案鎖無關。
import fs from 'node:fs';
import path from 'node:path';
import { isErrno } from './index.ts';
import { pidAlive } from './process.ts';

const LOCK_FILE = '.lock';
const LOCK_WAIT_MS = 2000;
const STALE_MS = 10_000;

/** 等太久還拿不到鎖。 */
export class LockBusy extends Error {
  constructor() {
    super('拿不到鎖：有其他程序正在寫這堂課，請再試一次');
  }
}

/** 鎖裡寫的：誰在什麼時候拿的。剛建立、還沒寫進內容時 null。 */
function ownerOf(content: string): { pid?: unknown; at?: unknown } | null {
  try {
    return Object(JSON.parse(content));
  } catch {
    return null;
  }
}

function isStale(lockFile: string): boolean {
  try {
    const { mtimeMs } = fs.statSync(lockFile);
    const content = fs.readFileSync(lockFile, 'utf8');
    const owner = ownerOf(content);
    if (!owner) return Date.now() - mtimeMs > STALE_MS;
    if (pidAlive(owner.pid) && Date.now() - Date.parse(String(owner.at)) <= STALE_MS) return false;
    // 讀完之後持有的程序可能才放掉鎖並結束，現在這個檔是下一個人的；內容沒變才是真的殘留
    return fs.readFileSync(lockFile, 'utf8') === content;
  } catch (e) {
    // 鎖剛好被放掉：不是殘留的鎖，回去重新拿
    if (isErrno(e, 'ENOENT')) return false;
    throw e;
  }
}

/** 清掉殘留的鎖；一次只有一個程序能清，不然後到的會清掉別人剛拿到的新鎖。別人正在清時回傳 false。 */
function clearStale(lockFile: string): boolean {
  const guard = `${lockFile}.clearing`;
  try {
    fs.closeSync(fs.openSync(guard, 'wx'));
  } catch (e) {
    if (!isErrno(e, 'EEXIST')) throw e;
    // 清到一半被強制結束的：放太久就拿掉，下一輪再清
    const since = fs.statSync(guard, { throwIfNoEntry: false })?.mtimeMs;
    if (since !== undefined && Date.now() - since > STALE_MS) fs.rmSync(guard, { force: true });
    return false;
  }
  try {
    if (isStale(lockFile)) fs.rmSync(lockFile, { force: true });
    return true;
  } finally {
    fs.rmSync(guard, { force: true });
  }
}

function tryLock(dir: string): boolean {
  const lockFile = path.join(dir, LOCK_FILE);
  try {
    const fd = fs.openSync(lockFile, 'wx');
    fs.writeSync(fd, JSON.stringify({ pid: process.pid, at: new Date().toISOString() }));
    fs.closeSync(fd);
    return true;
  } catch (e) {
    if (!isErrno(e, 'EEXIST')) throw e;
  }
  return isStale(lockFile) && clearStale(lockFile) ? tryLock(dir) : false;
}

const unlock = (dir: string): void => fs.rmSync(path.join(dir, LOCK_FILE), { force: true });
const pause = (): number => 15 + Math.random() * 20;
const sleepSync = (ms: number): unknown => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** 拿到 dir 的寫入鎖才做 act，做完放掉；等的時候卡住整個程序，只給跑完就結束的子命令用。拿不到丟 LockBusy。 */
export function withLockSync<T>(dir: string, act: () => T): T {
  const deadline = Date.now() + LOCK_WAIT_MS;
  while (!tryLock(dir)) {
    if (Date.now() > deadline) throw new LockBusy();
    sleepSync(pause());
  }
  try {
    return act();
  } finally {
    unlock(dir);
  }
}

/** 同上，等的時候不卡住事件迴圈，給 server 用。act 要是同步的：一做完就放掉鎖。 */
export async function withLock<T>(dir: string, act: () => T): Promise<T> {
  const deadline = Date.now() + LOCK_WAIT_MS;
  while (!tryLock(dir)) {
    if (Date.now() > deadline) throw new LockBusy();
    await new Promise((r) => setTimeout(r, pause()));
  }
  try {
    return act();
  } finally {
    unlock(dir);
  }
}
