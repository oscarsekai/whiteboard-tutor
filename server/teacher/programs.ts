// 在這台電腦上找程式：在哪裡、要用哪個直譯器跑、要開放哪個安裝位置。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Agent } from './sources/source.ts';

/** 執行檔與它的安裝位置：開放哪些唯讀、實際要執行什麼。 */
export interface Installed { file: string; run: string[]; readOnly: string[] }

/** WHITEBOARD_TUTOR_PROGRAM_DIRS：測試用，只在這些資料夾找程式，才不會用到這台電腦真的 AI。 */
const searchDirs = (): string[] => process.env.WHITEBOARD_TUTOR_PROGRAM_DIRS?.split(path.delimiter) ?? [
  ...(process.env.PATH ?? '').split(path.delimiter).filter(Boolean),
  path.join(os.homedir(), '.local', 'bin'), '/opt/homebrew/bin', '/usr/local/bin',
];

export function findOnPath(name: string): string | null {
  for (const dir of searchDirs()) {
    const file = path.join(dir, name);
    try {
      fs.accessSync(file, fs.constants.X_OK);
      if (fs.statSync(file).isFile()) return file;
    } catch {
      // 這個資料夾沒有，往下找
    }
  }
  return null;
}

/** `#!` 開頭的程式要用哪個直譯器跑；不是腳本時 null。 */
function interpreter(file: string): string[] | null {
  const fd = fs.openSync(file, 'r');
  const buf = Buffer.alloc(256);
  const n = fs.readSync(fd, buf, 0, 256, 0);
  fs.closeSync(fd);
  const m = /^#!\s*(\S+)[ \t]*([^\n]*)/.exec(buf.toString('utf8', 0, n));
  if (!m) return null;
  const args = m[2].trim().split(/\s+/).filter(Boolean);
  if (path.basename(m[1]) !== 'env') return [m[1], ...args];
  const rest = args[0] === '-S' ? args.slice(1) : args;
  const found = rest[0] ? findOnPath(rest[0]) : null;
  return found ? [fs.realpathSync(found), ...rest.slice(1)] : null;
}

/** 套件管理工具裝的開放那個套件的資料夾；單一執行檔只開放那個檔。 */
function installRoot(agent: Agent, file: string): string {
  const parts = file.split(path.sep);
  const at = parts.lastIndexOf('node_modules');
  if (at >= 0) return parts.slice(0, at + (parts[at + 1]?.startsWith('@') ? 3 : 2)).join(path.sep);
  return agent.installRoot?.(file) ?? file;
}

/** 這個 agent 裝在哪裡；沒裝時 null。 */
export function findAgent(agent: Agent): Installed | null {
  const found = findOnPath(agent.command);
  if (!found) return null;
  const file = fs.realpathSync(found);
  const script = interpreter(file);
  return { file, run: script ? [...script, file] : [file], readOnly: [installRoot(agent, file), ...(script ? [script[0]] : [])] };
}
