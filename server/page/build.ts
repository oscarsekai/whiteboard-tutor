// 找到這一版的成品，沒有就先打包。每一版各放一個資料夾，正在跑的舊 server 不會拿到新的檔案。
import fs from 'node:fs';
import path from 'node:path';
import type { LogLevel } from 'vite';
import { isErrno, openDataRoot } from '../files/index.ts';
import { pidAlive } from '../files/process.ts';
import { BOARD_DIR, bundleInto, HOME_DIR } from './bundle.ts';
import { projectDist } from './source.ts';

/** 留幾版舊的成品。 */
const KEEP = 3;

/** 之前打包到一半被關掉留下的；還在跑的是別的程序正在打包，不能刪。 */
function clearAbandoned(place: string): void {
  if (!fs.existsSync(place)) return;
  for (const name of fs.readdirSync(place)) {
    const pid = /^\.building-(\d+)$/.exec(name)?.[1];
    if (pid && !pidAlive(Number(pid))) fs.rmSync(path.join(place, name), { recursive: true, force: true });
  }
}

/** 只留最近的幾版舊成品。別的程序可能同時在清，已經不見的跳過。 */
function clearOld(place: string, version: string): void {
  const old = fs.readdirSync(place).filter((n) => !n.startsWith('.') && n !== version).flatMap((name) => {
    const dir = path.join(place, name);
    const stat = fs.statSync(dir, { throwIfNoEntry: false });
    return stat ? [{ dir, at: stat.mtimeMs }] : [];
  }).sort((a, b) => b.at - a.at);
  for (const { dir } of old.slice(KEEP)) fs.rmSync(dir, { recursive: true, force: true });
}

/** 先打包到暫存資料夾再改名：打包到一半的不會被當成成品。 */
async function buildIn(place: string, version: string, logLevel: LogLevel): Promise<string> {
  const dir = path.join(place, version);
  const tmp = path.join(place, `.building-${process.pid}`);
  clearAbandoned(place);
  fs.mkdirSync(tmp, { recursive: true });
  try {
    await bundleInto(tmp, logLevel);
    fs.renameSync(tmp, dir);
  } catch (e) {
    fs.rmSync(tmp, { recursive: true, force: true });
    if (!fs.existsSync(dir)) throw e; // 另一個程序剛好先打包好同一版，用它的
  }
  clearOld(place, version);
  return dir;
}

const notWritable = (e: unknown): boolean => isErrno(e, 'EACCES', 'EPERM', 'EROFS');

/** 成品的兩個資料夾：首頁那一個整個送得出去，白板頁與複習包的由 openPages 組進網頁。 */
export interface Built { home: string; board: string }
const partsOf = (dir: string): Built => ({ home: path.join(dir, HOME_DIR), board: path.join(dir, BOARD_DIR) });

export interface BuildOptions {
  version: string;
  /** 課程資料的根目錄：專案資料夾不能寫時，成品放在它底下。 */
  dataRoot: string;
  onBuild?: () => void;
  logLevel?: LogLevel;
}

/**
 * 這一版的成品放在哪；還沒打包就先打包。先看專案資料夾，不能寫才放到課程資料的根目錄底下。
 * 錯誤：兩處都不能寫、打包出錯時丟出原因。副作用：寫檔、清掉太舊的成品。
 */
export async function builtPages({ version, dataRoot, onBuild, logLevel = 'silent' }: BuildOptions): Promise<Built> {
  const spare = path.join(dataRoot, 'pages');
  const built = [projectDist, spare].map((place) => path.join(place, version)).find((dir) => fs.existsSync(dir));
  if (built) return partsOf(built);
  onBuild?.();
  try {
    return partsOf(await buildIn(projectDist, version, logLevel));
  } catch (e) {
    if (!notWritable(e)) throw e;
  }
  openDataRoot(dataRoot);
  return partsOf(await buildIn(spare, version, logLevel));
}
