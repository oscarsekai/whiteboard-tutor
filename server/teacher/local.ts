// 在檔案鎖裡執行老師程式：內建三家，或學習者自己填的指令。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnLocked, type LockedCommand } from './lock/index.ts';
import { cleanDetail, failureFrom } from './failure.ts';
import { changedSinceSaved, installProblem } from './folders.ts';
import { realPlace } from './place.ts';
import { createRun, killGroup, killTree } from './processes.ts';
import { findAgent, findOnPath } from './programs.ts';
import { agentById, COMMAND } from './sources/index.ts';
import type { Parsed } from './sources/source.ts';
import { localSource } from './traits.ts';
import { TeacherFailure, type StoredSource, type TeacherCall, type TeacherEvent } from './types.ts';

/** 白名單：只給執行與登入必要的，server 的 key 不會傳過去。 */
function baseEnv(workDir: string): Record<string, string> {
  const env: Record<string, string> = {
    HOME: path.join(workDir, 'home'), PATH: '/usr/bin:/bin:/usr/sbin:/sbin:/opt/homebrew/bin:/usr/local/bin',
    USER: os.userInfo().username, LOGNAME: os.userInfo().username, TERM: 'dumb', LANG: process.env.LANG || 'en_US.UTF-8',
    CLAUDE_CODE_TMPDIR: workDir, CLAUDE_TMPDIR: workDir,
  };
  if (process.env.TZ) env.TZ = process.env.TZ;
  return env;
}

interface Prepared { locked: LockedCommand; stdin: string; parse: (line: string) => Parsed; hasLog: boolean }

type Place = Omit<LockedCommand, 'command' | 'args'> & { run: string[] };

function agentPlace(root: string, id: string, env: Record<string, string>, workDir: string): Place {
  const agent = agentById(id);
  const installed = agent && findAgent(agent);
  if (!agent || !installed) throw new TeacherFailure('start', '這台電腦上找不到這個程式');
  const { run, readOnly } = installed;
  const problem = installProblem(readOnly, root);
  if (problem) throw new TeacherFailure('start', `${agent.name} 裝的位置${problem}`);
  const { readWrite, links, writePatterns, blockedHosts } = agent.login(os.homedir());
  return {
    run, env, workDir, readOnly, readWrite, listens: agent.listens, writePatterns, blockedHosts,
    links: links.map((l) => ({ at: path.join('home', l.at), to: l.to })),
  };
}

/** 這個來源用哪個程式、開放哪些位置；鎖的檢查程式也用這一份。root 是課程資料根目錄。 */
export function lockedCommand(root: string, source: StoredSource, workDir: string): Place {
  const env = baseEnv(workDir);
  fs.mkdirSync(path.join(workDir, 'home'), { recursive: true });
  if (source.kind === 'agent') return agentPlace(root, source.id, env, workDir);
  const own = source.command;
  const file = own ? COMMAND.program(own) : '';
  const found = path.isAbsolute(file) ? file : findOnPath(file);
  if (!found || !fs.existsSync(found)) throw new TeacherFailure('start', `找不到程式「${path.basename(file)}」`);
  const saved = { place: own?.place ?? null, folders: own ? COMMAND.folders(own) : [] };
  const problem = changedSinceSaved(found, saved, root);
  if (problem) throw new TeacherFailure('start', problem);
  return { run: [found], env, workDir, readOnly: [realPlace(found)], readWrite: saved.folders, exact: true };
}

function prepare(root: string, source: StoredSource, call: TeacherCall, workDir: string): Prepared {
  const { run: [command, ...first], ...where } = lockedCommand(root, source, workDir);
  const local = localSource(source);
  if (!local) throw new TeacherFailure('start', '這個來源不在這台電腦上執行');
  const { prompt, images } = call;
  const { model, effort } = source;
  const { args, stdin, files } = local.launch({ model, effort, prompt, images, workDir, ownArgs: source.command?.args ?? [] });
  for (const f of files ?? []) fs.writeFileSync(path.join(workDir, f.name), f.data);
  return { locked: { ...where, command, args: [...first, ...args] }, stdin, parse: local.parser(), hasLog: local.hasLog };
}

/** 佇列：程序的輸出是推進來的，外面用 for await 取。 */
function channel<T>() {
  const items: T[] = [];
  let wake: (() => void) | null = null;
  let closed = false;
  return {
    push(v: T) {
      items.push(v);
      wake?.();
    },
    close() {
      closed = true;
      wake?.();
    },
    async *[Symbol.asyncIterator](): AsyncGenerator<T> {
      for (;;) {
        while (items.length) {
          const v = items.shift();
          if (v !== undefined) yield v;
        }
        if (closed) return;
        await new Promise<void>((r) => (wake = r));
        wake = null;
      }
    },
  };
}

/**
 * 執行一次。老師用了不該開的工具就停掉，丟 TeacherFailure('tool')。中止或外面提早離開時整組程序強制結束，而且等它真的結束才返回。
 * onLog：每一行看得懂的事件紀錄。extraFiles：先放進專用資料夾的檔案（測試工具有沒有關掉用）。
 */
export async function* runLocal(
  root: string, source: StoredSource, call: TeacherCall, signal: AbortSignal,
  onLog?: (line: string) => void, extraFiles: { name: string; data: Buffer }[] = [],
): AsyncGenerator<TeacherEvent> {
  const run = createRun(root);
  let stop: (() => Promise<void>) | undefined;
  try {
    for (const f of extraFiles) fs.writeFileSync(path.join(run.dir, f.name), f.data);
    // 參數裡可能有 key；程式可能只印出其中一段，例如 `--key=值` 或 `Authorization: Bearer 值` 的值
    const secrets = (source.command?.args ?? []).flatMap((a) => [a, a.slice(a.indexOf('=') + 1), ...a.split(/[\s=:,;&@"']+/)]);
    const { locked, stdin, parse, hasLog } = prepare(root, source, call, run.dir);
    const child = await spawnLocked(locked);
    run.register(child);
    // 留在背景的程式跟著這次呼叫一起結束，不會之後還在改開放的資料夾
    child.once('exit', () => { if (child.pid) killGroup(child.pid); });
    const out = channel<TeacherEvent>();
    let stderr = '';
    let plain = ''; // 事件紀錄以外的標準輸出，程式啟動失敗時的訊息常在這裡
    let reported = '';
    let buffer = '';
    const decoder = new TextDecoder();
    const readLine = (line: string) => {
      const p = parse(line);
      if (p.log) onLog?.(line);
      else if (hasLog) plain = `${plain}${line}\n`.slice(-4000);
      if (p.error) reported = p.error;
      for (const e of p.events) out.push(e);
    };
    child.stdout?.on('data', (d: Buffer) => {
      buffer += decoder.decode(d, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) readLine(line);
    });
    child.stderr?.on('data', (d: Buffer) => {
      stderr = `${stderr}${d}`.slice(-8000);
      // 內建三家的標準錯誤也算動靜；自己填的指令只看標準輸出
      if (hasLog) out.push({ type: 'activity' });
    });
    let startError: Error | null = null;
    const ended = new Promise<number | null>((resolve) => {
      child.once('error', (e) => {
        startError = e;
        out.close();
        resolve(null);
      });
      child.once('close', (code) => {
        if (buffer) readLine(buffer);
        out.close();
        resolve(code);
      });
    });
    const kill = () => {
      if (child.pid && child.exitCode === null && child.signalCode === null) killTree(child.pid);
    };
    stop = async () => {
      signal.removeEventListener('abort', kill);
      kill();
      await ended;
    };
    signal.addEventListener('abort', kill, { once: true });
    if (signal.aborted) kill();
    child.stdin?.on('error', () => {}); // 程式沒讀完輸入就結束：原因看結束碼與錯誤訊息
    child.stdin?.end(stdin);
    for await (const e of out) {
      yield e;
      // 只有上網查是開放的。用了別的代表限制沒有擋住，不能讓它繼續
      if (e.type === 'forbidden_tool') throw new TeacherFailure('tool', e.name);
    }
    const code = await ended;
    if (signal.aborted) return;
    if (startError) throw new TeacherFailure('start', cleanDetail(String(startError), secrets));
    if (reported) throw failureFrom(reported, secrets);
    if (code !== 0) {
      const failure = failureFrom(`${plain}${stderr}`.trim(), secrets);
      if (source.kind === 'command' && failure.code === 'crashed') throw new TeacherFailure('start', failure.detail);
      throw failure;
    }
  } finally {
    await stop?.();
    run.remove();
  }
}
