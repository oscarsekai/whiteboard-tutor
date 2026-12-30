// 同一個資料根目錄只能有一個首頁 server：用一個檔案登記是誰、在哪個 port。
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { withLock, writeFileAtomic } from '../library/store.mjs';
import { processStart } from '../teacher/processes.ts';
import { isErrno } from '../shared/files.ts';
import { StartProblem } from './startProblem.ts';

/** 另一個 server 正在啟動（可能在建置前端）時最多等多久。 */
const STARTING_MS = 120_000;

const infoSchema = z.object({ pid: z.number().int(), start: z.string(), port: z.number().int().nullable(), version: z.string() });
export type RunningHome = z.infer<typeof infoSchema> & { port: number };

export interface Claim { listening(port: number): void; release(): void }

/** missing：沒有登記；broken：寫到一半被強制結束。 */
function readInfo(file: string): z.infer<typeof infoSchema> | 'missing' | 'broken' {
  let text: string;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (e) {
    if (isErrno(e, 'ENOENT')) return 'missing';
    throw e;
  }
  try {
    return infoSchema.parse(JSON.parse(text));
  } catch {
    return 'broken';
  }
}

/** 登記的那個程序還在不在。程序編號會被系統重複使用，所以連開始時間一起核對。 */
const isRunning = (info: ReturnType<typeof readInfo>): info is z.infer<typeof infoSchema> => typeof info === 'object' && processStart(info.pid) === info.start;

/** 登記成這個資料根目錄的 server；已經有一個在跑時回傳它的位置。 */
export async function claimHome(root: string, version: string): Promise<{ claim: Claim } | { running: RunningHome }> {
  const file = path.join(root, 'home-server.json');
  const mine = { pid: process.pid, start: processStart(process.pid) ?? '', port: null, version };
  const deadline = Date.now() + STARTING_MS;
  for (;;) {
    // 先寫好暫存檔再連結過去：別人看到這個檔時內容一定是完整的
    const tmp = `${file}.${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(mine));
    try {
      fs.linkSync(tmp, file);
      return {
        claim: {
          listening: (port) => writeFileAtomic(file, JSON.stringify({ ...mine, port })),
          release() {
            const info = readInfo(file);
            if (typeof info === 'object' && info.pid === process.pid) fs.rmSync(file, { force: true });
          },
        },
      };
    } catch (e) {
      if (!isErrno(e, 'EEXIST')) throw e;
    } finally {
      fs.rmSync(tmp, { force: true });
    }
    const info = readInfo(file);
    if (info === 'missing') continue;
    if (!isRunning(info)) {
      // 看過期與刪掉要在同一個鎖裡：不然會刪到另一個同時啟動的程序剛登記好的
      await withLock(root, () => {
        const now = readInfo(file);
        if (now !== 'missing' && !isRunning(now)) fs.rmSync(file, { force: true });
      });
      continue;
    }
    if (info.port !== null) return { running: { ...info, port: info.port } };
    if (Date.now() > deadline) throw new StartProblem(`另一個首頁（程序 ${info.pid}）一直沒有啟動完成，請先關掉它再試一次`, `another home page (process ${info.pid}) never finished starting. Stop it first, then try again.`);
    await new Promise((r) => setTimeout(r, 200));
  }
}
