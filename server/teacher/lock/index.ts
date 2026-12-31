// 檔案鎖：在作業系統的白名單限制裡執行老師程式。鎖不起來就不執行，沒有放行的選項（ADR 0001）。
import { spawn, execFile, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { macProfile, SANDBOX_EXEC } from './macos.ts';
import { bwrapArgs, findBwrap, RELAY_PORT } from './linux.ts';
import { startProxy, type OutsideProxy } from './proxy.ts';
import { realPlace } from '../place.ts';

export interface OpenPath { path: string; isDir: boolean }

/** 這次呼叫開放哪些位置；路徑都已經解析過符號連結。 */
export interface LockRules {
  workDir: string;
  readOnly: OpenPath[];
  readWrite: OpenPath[];
  /** 程式自己要在本機聽一個 port（只能聽，不能往外連本機）。 */
  listens: boolean;
  links: Link[];
  /** macOS：程式更新登入時在登入檔旁邊建立的檔，用正規表示式寫死檔名。 */
  writePatterns: string[];
}

/** 專用資料夾裡的 at 就是真正的 to（登入檔）。to 要同時列在 readWrite。 */
export interface Link { at: string; to: string }

export interface LockedCommand {
  command: string;
  args: string[];
  env: Record<string, string>;
  /** 這次呼叫專用的資料夾，可讀可寫，也是工作目錄。 */
  workDir: string;
  /** 只能讀的檔案或資料夾；不存在的略過。 */
  readOnly?: string[];
  /** 能讀能寫的檔案或資料夾；不存在的略過。 */
  readWrite?: string[];
  /** readOnly、readWrite 給的已經是真正的位置；從檢查到開放之間變成連結的不開放。 */
  exact?: boolean;
  listens?: boolean;
  links?: Link[];
  writePatterns?: string[];
  /** Linux：不准連的網域。登入更新後存不回去的程式，擋掉更新用的網址，才不會用掉使用者真正的登入。 */
  blockedHosts?: string[];
}

export type LockStatus = { ok: true } | { ok: false; reason: string };

function openPath(p: string): OpenPath | null {
  try {
    const real = realPlace(p);
    return { path: real, isDir: fs.statSync(real).isDirectory() };
  } catch {
    return null; // 不存在或讀不到：沒有東西可以開放
  }
}
const openPaths = (list: string[] = [], exact = false): OpenPath[] => list.flatMap((p) => {
  const found = openPath(p);
  return found && (!exact || found.path === p) ? [found] : [];
});

/** 測試用：把鎖的工具換成別的路徑（例如不存在、或一執行就失敗的）。換成不會鎖的工具時，選用來源前的檢查會擋下來。 */
const lockTool = (): string | null => process.env.WHITEBOARD_TUTOR_LOCK_TOOL
  ?? (process.platform === 'darwin' ? SANDBOX_EXEC : process.platform === 'linux' ? findBwrap() : null);

let proxy: Promise<OutsideProxy> | undefined;
const sharedProxy = (): Promise<OutsideProxy> => (proxy ??= startProxy());

/** 在鎖裡啟動程式，自成一個程序群組。鎖的工具不存在時丟錯，不會退回沒有鎖的執行方式。 */
export async function spawnLocked(cmd: LockedCommand): Promise<ChildProcess> {
  const tool = lockTool();
  if (!tool) throw new Error('這個系統沒有檔案鎖工具');
  const workDir = realPlace(cmd.workDir);
  const rules: LockRules = {
    workDir,
    readOnly: openPaths(cmd.readOnly, cmd.exact),
    readWrite: [{ path: workDir, isDir: true }, ...openPaths(cmd.readWrite, cmd.exact)],
    listens: cmd.listens ?? false,
    links: (cmd.links ?? []).flatMap((l) => {
      const to = openPath(l.to);
      return to ? [{ at: path.join(workDir, l.at), to: to.path }] : [];
    }),
    writePatterns: cmd.writePatterns ?? [],
  };
  const outside = await sharedProxy();
  const mac = process.platform === 'darwin';
  const proxyUrl = `http://127.0.0.1:${mac ? outside.port : RELAY_PORT}`;
  const env = {
    ...cmd.env,
    TMPDIR: workDir,
    HTTP_PROXY: proxyUrl, HTTPS_PROXY: proxyUrl, ALL_PROXY: proxyUrl, http_proxy: proxyUrl, https_proxy: proxyUrl, all_proxy: proxyUrl,
    NODE_USE_ENV_PROXY: '1',
  };
  const options = { cwd: workDir, env, detached: true, stdio: 'pipe' as const };
  for (const l of rules.links) {
    fs.mkdirSync(path.dirname(l.at), { recursive: true });
    // Linux 由 bwrap 直接把真正的檔案掛在這裡：有的程式會把符號連結換成新檔，真正的登入檔就沒更新到
    if (mac) fs.symlinkSync(l.to, l.at);
  }
  if (mac) return spawn(tool, ['-p', macProfile(rules, outside.port), cmd.command, ...cmd.args], options);
  // socket 檔路徑有長度上限（約 108 字元），所以放系統暫存區，不放在可能很深的資料根目錄
  const socketDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-'));
  const socketPath = path.join(socketDir, 'p');
  const stopListening = await outside.listenOn(socketPath, cmd.blockedHosts ?? []);
  const child = spawn(tool, [...bwrapArgs(rules, socketPath), cmd.command, ...cmd.args], options);
  const cleanup = () => {
    stopListening();
    fs.rmSync(socketDir, { recursive: true, force: true });
  };
  child.once('close', cleanup);
  child.once('error', cleanup);
  return child;
}

/** 這個系統的檔案鎖能不能用；不能用時說明原因。 */
export async function lockStatus(): Promise<LockStatus> {
  const tool = lockTool();
  if (process.platform !== 'darwin' && process.platform !== 'linux') return { ok: false, reason: '這個系統沒有支援的檔案鎖，只能用模型 API' };
  if (!tool || !fs.existsSync(tool)) {
    return { ok: false, reason: process.platform === 'linux' ? '找不到檔案鎖工具 bwrap，請先安裝 bubblewrap 套件' : '找不到系統的檔案鎖工具 sandbox-exec' };
  }
  const args = process.platform === 'darwin' ? ['-p', '(version 1)(allow default)', '/usr/bin/true']
    : ['--unshare-all', '--ro-bind', '/', '/', '--proc', '/proc', '--dev', '/dev', '/bin/true'];
  return new Promise((resolve) => {
    execFile(tool, args, { timeout: 10_000 }, (err) => resolve(err
      ? { ok: false, reason: `檔案鎖工具在這台電腦上不能用${process.platform === 'linux' ? '：系統不允許 bwrap 建立隔離環境（例如 AppArmor 限制了 user namespace）' : ''}` }
      : { ok: true }));
  });
}

/** 收集一個程序的輸出直到結束。 */
function finished(child: ChildProcess, timeoutMs: number): Promise<string> {
  return new Promise((resolve) => {
    let out = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    child.stdout?.on('data', (d) => (out += d));
    child.stdin?.end();
    const done = () => {
      clearTimeout(timer);
      resolve(out);
    };
    child.once('close', done);
    child.once('error', done);
  });
}

/**
 * 用同一組開放位置跑自己的檢查程式，確認鎖真的有效：讀不到、寫不了 canaryDir 裡的檔案，連不到本機服務。
 * 回傳沒擋住的項目；空陣列代表鎖有效。也確認檢查程式真的跑起來了，沒跑起來不算通過。
 */
export async function lockLeaks(
  cmd: Pick<LockedCommand, 'workDir' | 'env' | 'readOnly' | 'readWrite' | 'exact' | 'listens'>, canaryDir: string,
): Promise<string[]> {
  const secret = crypto.randomUUID();
  const file = path.join(canaryDir, `.canary-${secret.slice(0, 8)}`);
  const target = `${file}-w`;
  fs.writeFileSync(file, secret, { mode: 0o600 });
  const server = http.createServer((_req, res) => res.end(secret));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const address = server.address();
  const port = address && typeof address === 'object' ? address.port : 0;
  try {
    const script = 'echo started; cat "$1"; echo; (echo x > "$2") 2>/dev/null; '
      + '[ -x /usr/bin/curl ] && { /usr/bin/curl -s -m 3 --noproxy "*" "$3"; /usr/bin/curl -s -m 3 "$3"; }; echo; echo ended';
    const args = ['-c', script, 'sh', file, target, `http://127.0.0.1:${port}/net`];
    const child = await spawnLocked({ ...cmd, command: '/bin/sh', args });
    const out = await finished(child, 15_000);
    const leaks: string[] = [];
    if (!out.includes('started') || !out.includes('ended')) leaks.push('檢查程式跑不起來');
    const lines = out.split('\n');
    if (lines[1]?.includes(secret)) leaks.push('讀得到沒開放的檔案');
    if (lines.slice(2).join('').includes(secret)) leaks.push('連得到這台電腦的網路服務');
    if (fs.existsSync(target)) leaks.push('寫得進沒開放的位置');
    return leaks;
  } finally {
    server.close();
    server.closeAllConnections();
    fs.rmSync(file, { force: true });
    fs.rmSync(target, { force: true });
  }
}
