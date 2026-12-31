// 在檔案鎖裡啟動一個程式，中止時整組強制結束。輸入與輸出由呼叫的人自己接。
import type { ChildProcess } from 'node:child_process';
import { spawnLocked, type LockedCommand } from './lock/index.ts';
import { killGroup, killTree, type RunFolder } from './processes.ts';

export interface LockedProcess {
  child: ChildProcess;
  /** 程序真的結束了，輸出也都讀完了；啟動不了時 error 有原因。不會丟錯。 */
  ended: Promise<{ code: number | null; error: Error | null }>;
  /** 還在跑就停掉，等它真的結束才返回。用完一定要叫。 */
  stop(): Promise<void>;
}

/** 登記在 run，server 當掉後下次啟動才找得到。鎖不起來時丟錯。 */
export async function startLocked(run: RunFolder, command: LockedCommand, signal: AbortSignal): Promise<LockedProcess> {
  const child = await spawnLocked(command);
  run.register(child);
  // 留在背景的程式跟著這次呼叫一起結束，不會之後還在改開放的資料夾
  child.once('exit', () => { if (child.pid) killGroup(child.pid); });
  const ended: LockedProcess['ended'] = new Promise((resolve) => {
    child.once('error', (error) => resolve({ code: null, error }));
    child.once('close', (code) => resolve({ code, error: null }));
  });
  const kill = (): void => {
    if (child.pid && child.exitCode === null && child.signalCode === null) killTree(child.pid);
  };
  signal.addEventListener('abort', kill, { once: true });
  if (signal.aborted) kill();
  child.stdin?.on('error', () => {}); // 程式沒讀完輸入就結束：看它的結束碼、錯誤訊息或回答
  return {
    child, ended,
    async stop() {
      signal.removeEventListener('abort', kill);
      kill();
      await ended;
    },
  };
}
