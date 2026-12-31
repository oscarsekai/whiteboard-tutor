// macOS 檔案鎖：把要開放的位置寫成 sandbox-exec 的設定。
import type { LockRules } from './index.ts';
import { MAC_READ_DIRS, MAC_READ_FILES, MAC_DEVICES, MAC_SERVICES } from './system-paths.ts';

export const SANDBOX_EXEC = '/usr/bin/sandbox-exec';

const quote = (s: string): string => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
const filters = (kind: string, values: string[]): string => values.map((v) => `(${kind} ${quote(v)})`).join(' ');

/** 規則裡的路徑都要是解析過符號連結的真正位置：核心用真正的位置比對。 */
export function macProfile(rules: LockRules, proxyPort: number): string {
  const files = (list: LockRules['readWrite'], isDir: boolean) => list.filter((e) => e.isDir === isDir).map((e) => e.path);
  const all = [...rules.readOnly, ...rules.readWrite];
  const openedDirs = files(rules.readWrite, true).filter((p) => p !== rules.workDir);
  const swappable = [
    ...files(rules.readWrite, false).map((p) => `(literal ${quote(p)})`), ...rules.writePatterns.map((p) => `(regex #"${p}")`),
  ];
  const systemFiles = filters('literal', [...MAC_READ_FILES, ...MAC_DEVICES]);
  const lines = [
    '(version 1)',
    '(allow default)',
    // 檔案：預設全部不能讀寫。只留檔案存不存在、多大這類資訊，程式沿路徑找檔案時要用
    '(deny file-read-data file-read-xattr file-write* file-link file-clone file-issue-extension)',
    `(allow file-read-data file-read-xattr ${filters('subpath', MAC_READ_DIRS)} ${systemFiles} (subpath "/dev/fd"))`,
    // 同一批使用者檔案的另一個路徑
    '(deny file-read-data file-read-xattr (subpath "/System/Volumes/Data"))',
    `(allow file-write-data ${filters('literal', MAC_DEVICES)} (subpath "/dev/fd"))`,
    ...(all.some((e) => e.isDir) ? [`(allow file-read-data file-read-xattr ${filters('subpath', files(all, true))})`] : []),
    ...(all.some((e) => !e.isDir) ? [`(allow file-read-data file-read-xattr ${filters('literal', files(all, false))})`] : []),
    ...(files(rules.readWrite, true).length
      ? [`(allow file-write* file-link file-clone ${filters('subpath', files(rules.readWrite, true))})`] : []),
    ...(files(rules.readWrite, false).length ? [`(allow file-write* ${filters('literal', files(rules.readWrite, false))})`] : []),
    ...rules.writePatterns.map((p) => `(allow file-read-data file-read-xattr file-write* (regex #"${p}"))`),
    // 開放的位置本身不能被換成連結（或搬走再放一個）：下一次呼叫會照連結指到的地方開放。改名換上一般檔案可以，更新登入要用
    ...(swappable.length
      ? [`(deny file-write-create (require-all (require-any ${swappable.join(' ')}) (require-not (vnode-type REGULAR-FILE))))`] : []),
    ...(openedDirs.length ? [`(deny file-write-create file-write-unlink ${filters('literal', openedDirs)})`] : []),
    // 網路：只能經過我們的代理，它不連這台電腦自己；unix socket 也不行（有的工具靠它在鎖外開程序）
    '(deny network*)',
    `(allow network-outbound (remote ip "localhost:${proxyPort}"))`,
    ...(rules.listens ? ['(allow network-bind network-inbound (local ip "localhost:*"))'] : []),
    // 不能請系統或別的程式代勞，也看不到、停不掉鎖外的程序
    '(deny lsopen)(deny appleevent-send)(deny job-creation)',
    '(deny mach-lookup)(deny mach-register)',
    `(allow mach-lookup ${filters('global-name', MAC_SERVICES)})`,
    '(deny process-info* (target others))(allow process-info* (target same-sandbox))',
    '(deny signal)(allow signal (target same-sandbox))',
    '(deny sysctl-read (sysctl-name-prefix "kern.procargs"))',
  ];
  return lines.join('\n');
}
