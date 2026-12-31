// Linux 檔案鎖：用 bwrap 組一個只看得到開放位置的檔案系統，並拿掉網路，對外只剩通到代理的一個 socket 檔。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { LockRules } from './index.ts';
import { LINUX_READ_PATHS } from './system-paths.ts';

/** 鎖裡旁邊沒有 package.json，掛進去時副檔名用 .mts，Node 才知道是 ES module。 */
const RELAY = path.join(path.dirname(fileURLToPath(import.meta.url)), 'linux-relay.ts');
/** 鎖裡轉接程式聽的 port；鎖裡是獨立的網路，不會跟外面相衝。 */
export const RELAY_PORT = 8118;

/** 找 PATH 裡的 bwrap；沒裝時 null。 */
export function findBwrap(): string | null {
  for (const dir of (process.env.PATH ?? '').split(path.delimiter).filter(Boolean)) {
    const file = path.join(dir, 'bwrap');
    try {
      fs.accessSync(file, fs.constants.X_OK);
      return file;
    } catch {
      // 這個資料夾沒有，往下找
    }
  }
  return null;
}

/** bwrap 的參數，後面接要執行的程式。socketPath 是代理的 socket 檔。 */
export function bwrapArgs(rules: LockRules, socketPath: string): string[] {
  const args = ['--unshare-all', '--die-with-parent', '--new-session', '--cap-drop', 'ALL'];
  for (const p of LINUX_READ_PATHS) args.push('--ro-bind-try', p, p);
  args.push('--proc', '/proc', '--dev', '/dev', '--tmpfs', '/tmp');
  for (const e of rules.readOnly) args.push('--ro-bind', e.path, e.path);
  for (const e of rules.readWrite) args.push('--bind', e.path, e.path);
  for (const l of rules.links) args.push('--bind', l.to, l.at);
  args.push('--ro-bind', process.execPath, '/.wb/node', '--ro-bind', RELAY, '/.wb/relay.mts', '--bind', socketPath, '/.wb/proxy.sock');
  // 24.3 以前的 Node 執行 TypeScript 會在 stderr 印警告，會混進老師程式的錯誤訊息
  const relay = ['/.wb/node', '--disable-warning=ExperimentalWarning', '/.wb/relay.mts'];
  args.push('--chdir', rules.workDir, '--', ...relay, '/.wb/proxy.sock', String(RELAY_PORT), '--');
  return args;
}
