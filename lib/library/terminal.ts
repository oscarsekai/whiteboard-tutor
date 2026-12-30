// 終端機那邊的白板 server：還在跑就算「正在終端機上課」。
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { FILES, pidAlive } from './store.mjs';

export interface TerminalServer { pid: number; port: number }

/** 時鐘的誤差：程序開始的時間只精確到秒。 */
const CLOCK_SLACK_MS = 5000;

/** 核對程序真的是當時登記的那個白板 server：編號會被系統重複使用，登記之後才開始的就是別人（可能是另一堂課的）。 */
function isWhiteboardServer(pid: number, startedAt: unknown): boolean {
  try {
    const command = execFileSync('/bin/ps', ['-o', 'lstart=,command=', '-p', String(pid)], { encoding: 'utf8', env: { LC_ALL: 'C', TZ: 'UTC' }, stdio: ['ignore', 'pipe', 'ignore'] });
    // 例如 `Wed Dec 23 10:00:00 2026 node …/whiteboard.mjs serve …`
    const began = Date.parse(command.trim().split(/\s+/).slice(0, 5).join(' ') + ' UTC');
    if (typeof startedAt === 'string' && began > Date.parse(startedAt) + CLOCK_SLACK_MS) return false;
    return /whiteboard\.mjs\s+serve\s/.test(command);
  } catch {
    return false; // 程序已經不在
  }
}

/** 這堂課的白板 server；沒在跑、當掉或資訊壞掉時 null。 */
export function terminalServer(dir: string): TerminalServer | null {
  let info: unknown;
  try {
    info = JSON.parse(fs.readFileSync(path.join(dir, FILES.server), 'utf8'));
  } catch {
    return null;
  }
  if (typeof info !== 'object' || info === null || !('pid' in info) || !('port' in info)) return null;
  const { pid, port } = info;
  if (typeof pid !== 'number' || typeof port !== 'number') return null;
  return pidAlive(pid) && isWhiteboardServer(pid, 'startedAt' in info ? info.startedAt : null) ? { pid, port } : null;
}
