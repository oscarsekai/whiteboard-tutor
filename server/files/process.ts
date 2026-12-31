// 程序還在不在、什麼時候開始的。
import { execFileSync } from 'node:child_process';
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

/** 用 ps 查一個程序的幾個欄位；程序不在時 null。 */
function ps(pid: number, fields: string, env: Record<string, string> = {}): string | null {
  try {
    return execFileSync('/bin/ps', ['-o', fields, '-p', String(pid)], {
      encoding: 'utf8', env: { LC_ALL: 'C', ...env }, stdio: ['ignore', 'pipe', 'ignore'],
    }).trim() || null;
  } catch {
    return null; // 找不到這個程序時結束碼是 1
  }
}

/** 程序的開始時間，照 ps 印的樣子，只拿來比是不是同一個；程序不在時 null。登記檔裡存的就是它，改寫法會認不出正在跑的。副作用：執行 ps。 */
export const processStart = (pid: number): string | null => ps(pid, 'lstart=');

/** 程序什麼時候開始（毫秒，只精確到秒）、執行的是什麼指令；程序不在時 null。副作用：執行 ps。 */
export function processInfo(pid: number): { began: number; command: string } | null {
  // 例如 `Wed Dec 23 10:00:00 2026 node …/whiteboard.mjs serve …`
  const words = ps(pid, 'lstart=,command=', { TZ: 'UTC' })?.split(/\s+/);
  return words ? { began: Date.parse(`${words.slice(0, 5).join(' ')} UTC`), command: words.slice(5).join(' ') } : null;
}
