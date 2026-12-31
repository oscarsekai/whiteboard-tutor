// 終端機那邊的白板 server：登記、找出來、停掉。還在跑就算「正在終端機上課」。
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { terminalRegistration, type TerminalRegistration } from '../../shared/schemas/registrations.ts';
import { isErrno } from '../files/index.ts';
import { pidAlive } from '../files/process.ts';
import { LessonError } from './errors.ts';
import { FILES } from './names.ts';
import { terminalWrite } from './writes.ts';

export interface TerminalServer { pid: number; port: number }

/** 時鐘的誤差：程序開始的時間只精確到秒。 */
const CLOCK_SLACK_MS = 5000;
/** 停的時候最多等多久：server 收尾會等還在生的插圖（每張最多 60 秒）再匯出複習包。 */
const STOP_WAIT_MS = 90_000;

const fileOf = (dir: string): string => path.join(dir, FILES.server);

/** 登記的內容；沒有登記、內容壞掉（例如寫到一半被強制結束）時 null。不管那個程序還在不在。 */
export function registeredServer(dir: string): TerminalRegistration | null {
  let text: string;
  try {
    text = fs.readFileSync(fileOf(dir), 'utf8');
  } catch (e) {
    if (isErrno(e, 'ENOENT')) return null;
    throw e;
  }
  try {
    return terminalRegistration.parse(JSON.parse(text));
  } catch {
    return null;
  }
}

/** 核對程序真的是當時登記的那個白板 server：編號會被系統重複使用，登記之後才開始的就是別人（可能是另一堂課的）。 */
function isWhiteboardServer(pid: number, startedAt: string | undefined): boolean {
  try {
    const command = execFileSync('/bin/ps', ['-o', 'lstart=,command=', '-p', String(pid)], {
      encoding: 'utf8', env: { LC_ALL: 'C', TZ: 'UTC' }, stdio: ['ignore', 'pipe', 'ignore'],
    });
    // 例如 `Wed Dec 23 10:00:00 2026 node …/whiteboard.mjs serve …`
    const began = Date.parse(command.trim().split(/\s+/).slice(0, 5).join(' ') + ' UTC');
    if (startedAt !== undefined && began > Date.parse(startedAt) + CLOCK_SLACK_MS) return false;
    return /whiteboard\.mjs\s+serve\s/.test(command);
  } catch {
    return false; // 程序已經不在
  }
}

/** 這堂課的白板 server；沒在跑、當掉或資訊壞掉時 null。 */
export function terminalServer(dir: string): TerminalServer | null {
  let info: TerminalRegistration | null;
  try {
    info = registeredServer(dir);
  } catch {
    return null;
  }
  if (!info || info.port === null) return null;
  const { pid, port, startedAt } = info;
  return pidAlive(pid) && isWhiteboardServer(pid, startedAt) ? { pid, port } : null;
}

/** 別的程序已經在開這堂課的白板 server 時丟 LessonError。 */
export function mustNotBeServed(dir: string): void {
  const existing = registeredServer(dir);
  if (existing && existing.pid !== process.pid && pidAlive(existing.pid)) {
    const where = existing.port === null ? '還在準備網頁' : `port ${existing.port}`;
    throw new LessonError(`這堂課已經有 server 在跑（pid ${existing.pid}，${where}）`);
  }
}

/**
 * 登記這個程序是這堂課的白板 server。port 是 null 代表還在準備網頁：stop 找得到它，但還不算在終端機上課。
 * 啟動途中網頁可能開始寫或接手了，或另一個 server 先登記了，那時丟 LessonError。
 */
export const registerServer = (dir: string, port: number | null): Promise<void> => terminalWrite(dir, () => {
  mustNotBeServed(dir);
  fs.writeFileSync(fileOf(dir), JSON.stringify({ port, pid: process.pid, startedAt: new Date().toISOString() }) + '\n');
});

/** 這個程序不再是這堂課的白板 server；登記的是別的程序時不動。 */
export function unregisterServer(dir: string): void {
  if (registeredServer(dir)?.pid === process.pid) fs.rmSync(fileOf(dir), { force: true });
}

/** `stop`：對登記的程序送 SIGTERM，等它結束；沒有 server 在跑時直接成功。 */
export async function stopServer(dir: string): Promise<void> {
  const info = registeredServer(dir);
  if (!info) return;
  if (pidAlive(info.pid)) {
    process.kill(info.pid, 'SIGTERM');
    const deadline = Date.now() + STOP_WAIT_MS;
    // server 收尾的最後一步是刪登記再結束；已結束但父程序還沒回收的程序仍會被 kill(0) 當成活著
    while (pidAlive(info.pid) && fs.existsSync(fileOf(dir))) {
      if (Date.now() > deadline) throw new LessonError(`server（pid ${info.pid}）90 秒內沒有結束`);
      await new Promise((r) => setTimeout(r, 50));
    }
  }
  // 程序已經不在但留下登記（例如被強制結束）：清掉
  fs.rmSync(fileOf(dir), { force: true });
}
