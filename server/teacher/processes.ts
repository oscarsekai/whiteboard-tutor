// 老師程序的登記與停止。停之前先核對開始時間，不只看程序編號：編號會被系統重複使用。
import { execFileSync, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { isErrno } from '../files/index.ts';
import { runRegistration, type RunRegistration } from '../../shared/schemas/registrations.ts';

/** 程序的開始時間；程序不在時 null。 */
export function processStart(pid: number): string | null {
  try {
    const options = { encoding: 'utf8' as const, env: { LC_ALL: 'C' }, stdio: ['ignore' as const, 'pipe' as const, 'ignore' as const] };
    return execFileSync('/bin/ps', ['-o', 'lstart=', '-p', String(pid)], options).trim() || null;
  } catch {
    return null; // ps 找不到這個程序時結束碼是 1
  }
}

/** 一個程序底下的所有子孫，包含自己另開群組的。 */
function descendants(pid: number): number[] {
  let table: string;
  try {
    table = execFileSync('/bin/ps', ['-axo', 'pid=,ppid='], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return [];
  }
  const children = new Map<number, number[]>();
  for (const line of table.split('\n')) {
    const [p, parent] = line.trim().split(/\s+/).map(Number);
    if (p) children.set(parent, [...(children.get(parent) ?? []), p]);
  }
  const out: number[] = [];
  const walk = (p: number) => {
    for (const c of children.get(p) ?? []) {
      out.push(c);
      walk(c);
    }
  };
  walk(pid);
  return out;
}

function killOne(pid: number): void {
  try {
    process.kill(pid, 'SIGKILL');
  } catch (e) {
    if (!isErrno(e, 'ESRCH')) throw e; // 已經結束了
  }
}

/** 停掉同一組還留著的；帶頭的程式可能已經結束。 */
export function killGroup(pid: number): void {
  try {
    process.kill(-pid, 'SIGKILL');
  } catch (e) {
    // ESRCH：沒有留下別的；macOS 上只剩還沒被系統收走的結束程序時是 EPERM
    if (!isErrno(e, 'ESRCH', 'EPERM')) throw e;
  }
}

/** 整組一起停。鎖裡的程式不需要收尾，直接強制結束，才不會在停掉之後又寫東西。 */
export function killTree(pid: number): void {
  const all = descendants(pid);
  // 帶頭的程式可能剛好自己結束，這時不算錯
  killGroup(pid);
  for (const p of all) killOne(p);
}

export interface RunFolder { dir: string; register(child: ChildProcess): void; remove(): void }

const runsDir = (root: string): string => path.join(root, 'runs');

/** 這次呼叫專用的資料夾，用完刪除；登記程序，server 當掉後下次啟動才找得到。 */
export function createRun(root: string): RunFolder {
  const base = path.join(runsDir(root), crypto.randomUUID());
  const dir = `${base}.d`;
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  return {
    dir,
    register(child) {
      if (child.pid) fs.writeFileSync(`${base}.json`, JSON.stringify({ pid: child.pid, start: processStart(child.pid) }));
    },
    remove() {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
      fs.rmSync(`${base}.json`, { force: true });
    },
  };
}

/** server 啟動時：停掉上次留下、仍在跑的老師程序，刪掉留下的專用資料夾。 */
export function cleanRuns(root: string): void {
  const base = runsDir(root);
  if (!fs.existsSync(base)) return;
  for (const name of fs.readdirSync(base)) {
    if (name.endsWith('.json')) {
      let info: RunRegistration | undefined;
      try {
        info = runRegistration.safeParse(JSON.parse(fs.readFileSync(path.join(base, name), 'utf8'))).data;
      } catch {
        // 寫到一半被強制關掉的登記檔：沒有可以核對的程序
      }
      if (info && processStart(info.pid) === info.start) killTree(info.pid);
    }
    fs.rmSync(path.join(base, name), { recursive: true, force: true, maxRetries: 3 });
  }
}
