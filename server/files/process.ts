// 程序還在不在。
import { isErrno } from './index.ts';

/** 程序還在嗎（kill 0 只探測、不送訊號）。不是程序編號的一律 false。副作用：無。 */
export function pidAlive(pid: unknown): boolean {
  if (typeof pid !== 'number' || !Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return isErrno(e, 'EPERM');
  }
}
