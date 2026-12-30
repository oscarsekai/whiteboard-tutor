#!/usr/bin/env node
// 課堂工具：node bin/whiteboard.mjs <子命令> <白板課資料夾> [選項]。
// 失敗時錯誤只寫 stderr、stdout 不印東西、非 0 結束。
import fs from 'node:fs';
import {
  assertBuiltInTutor, assertTerminalMayWrite, createLesson,
  lessonDir, LessonError, withLockSync,
} from '../server/library/store.mjs';
import { BrokenFile } from '../server/files/index.ts';

const USAGE = '用法：whiteboard.mjs <new|plan|turn|wait|say|tutor|end|export|serve|stop> <白板課資料夾> [選項]';

/** 解析 `--key value`、`--flag`，其餘當位置參數。 */
function parseArgs(argv, { multi = [], flags = [] } = {}) {
  const opts = {};
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      if (flags.includes(key)) {
        opts[key] = true;
        continue;
      }
      if (i + 1 >= argv.length) throw new LessonError(`${a} 後面缺值`);
      const value = argv[++i];
      if (multi.includes(key)) (opts[key] ??= []).push(value);
      else opts[key] = value;
    } else positional.push(a);
  }
  return { opts, positional };
}

/** 第二個位置參數是檔名；省略或 `-` 時讀 stdin。 */
function readInput(file) {
  return !file || file === '-' ? fs.readFileSync(0, 'utf8') : fs.readFileSync(file, 'utf8');
}

const print = (obj) => process.stdout.write((typeof obj === 'string' ? obj : JSON.stringify(obj)) + '\n');

async function main(argv) {
  if (Number(process.versions.node.split('.')[0]) < 24) throw new LessonError(`需要 Node.js 24 以上，現在是 ${process.versions.node}`);
  const [sub, ...rest] = argv;
  switch (sub) {
    case 'new': {
      const { opts } = parseArgs(rest, { multi: ['source'] });
      if (opts.tutor !== undefined) assertBuiltInTutor(opts.tutor);
      print(createLesson({ title: opts.title, mode: opts.mode, input: opts.input ?? null, sources: opts.source ?? [], tone: opts.tone ?? null, tutor: opts.tutor ?? null }));
      return 0;
    }
    case 'plan': {
      const { positional } = parseArgs(rest);
      const dir = lessonDir(positional[0]);
      assertTerminalMayWrite(dir);
      const { writeBlueprint } = await import('../server/classroom/blueprint.mjs');
      const text = readInput(positional[1]);
      withLockSync(dir, () => writeBlueprint(dir, text));
      return 0;
    }
    case 'turn': {
      const { opts, positional } = parseArgs(rest, { flags: ['final', 'part'] });
      const dir = lessonDir(positional[0]);
      assertTerminalMayWrite(dir);
      const { submitTurn } = await import('../server/classroom/turn.mjs');
      print(submitTurn(dir, readInput(positional[1]), { final: Boolean(opts.final), part: Boolean(opts.part) }));
      return 0;
    }
    case 'wait': {
      const { opts, positional } = parseArgs(rest);
      const dir = lessonDir(positional[0]);
      const { waitForEvents } = await import('../server/classroom/events.mjs');
      const after = Number(opts.after ?? 0);
      const timeout = opts.timeout === undefined ? undefined : Number(opts.timeout);
      if (!Number.isInteger(after) || after < 0) throw new LessonError('--after 要是 0 以上的整數');
      if (timeout !== undefined && !(timeout > 0)) throw new LessonError('--timeout 要是正數（秒）');
      const result = await waitForEvents(dir, after, timeout);
      if (!result) return 2;
      for (const ev of result.events) print(ev);
      print({ cursor: result.cursor });
      return 0;
    }
    case 'say': {
      const { positional } = parseArgs(rest);
      const dir = lessonDir(positional[0]);
      assertTerminalMayWrite(dir);
      const { sayTerminal } = await import('../server/classroom/events.mjs');
      print({ seq: sayTerminal(dir, positional[1] ?? '').seq });
      return 0;
    }
    case 'tutor': {
      const { positional } = parseArgs(rest);
      const dir = lessonDir(positional[0]);
      assertTerminalMayWrite(dir);
      const { setTutor } = await import('../server/classroom/events.mjs');
      setTutor(dir, positional[1]);
      return 0;
    }
    case 'end': {
      const { positional } = parseArgs(rest);
      const dir = lessonDir(positional[0]);
      assertTerminalMayWrite(dir);
      const { endLesson } = await import('../server/classroom/events.mjs');
      print({ seq: endLesson(dir).seq });
      return 0;
    }
    case 'export': {
      const { positional } = parseArgs(rest);
      const dir = lessonDir(positional[0]);
      const { terminalReview } = await import('../server/review/review.mjs');
      print(withLockSync(dir, () => terminalReview(dir)));
      return 0;
    }
    case 'serve': {
      const { opts, positional } = parseArgs(rest);
      const dir = lessonDir(positional[0]);
      assertTerminalMayWrite(dir);
      const { serve } = await import('../server/terminal/server.mjs');
      let port;
      if (opts.port !== undefined) {
        port = Number(opts.port);
        if (!Number.isInteger(port) || port < 1 || port > 65535) throw new LessonError('--port 要是 1–65535 的整數');
      }
      const { url } = await serve(dir, { port });
      const { readApiKey } = await import('../server/classroom/illustrate.mjs');
      print(`ready ${url}`);
      // 這堂課的插圖用哪一種：有 key 生圖，沒有 key 由老師畫 SVG 場景
      print(`illustration ${readApiKey() ? 'gemini' : 'svg'}`);
      return null; // server 持續執行，收到訊號才結束
    }
    case 'stop': {
      const { positional } = parseArgs(rest);
      const dir = lessonDir(positional[0]);
      const { stopServer } = await import('../server/terminal/server.mjs');
      await stopServer(dir);
      return 0;
    }
    default:
      throw new LessonError(USAGE);
  }
}

main(process.argv.slice(2)).then(
  (code) => {
    if (code !== null) process.exitCode = code;
  },
  (err) => {
    process.stderr.write(`${err instanceof LessonError || err instanceof BrokenFile ? err.message : err.stack || err}\n`);
    process.exitCode = 1;
  },
);
