// 課堂工具的每個子命令：讀參數，轉給課程庫與上課流程，把結果印到 stdout。
import fs from 'node:fs';
import { parseArgs } from './args.ts';
import { BrokenFile } from '../server/files/index.ts';
import { createLesson } from '../server/library/create.ts';
import { LessonError } from '../server/library/errors.ts';
import { assertBuiltInTutor } from '../server/library/preferences.ts';
import { lessonDir } from '../server/library/store.ts';
import { stopServer } from '../server/library/terminal.ts';
import { terminalLesson, terminalWriteSync } from '../server/library/writes.ts';

const USAGE = '用法：whiteboard.mjs <new|plan|turn|wait|say|tutor|end|export|serve|stop> <白板課資料夾> [選項]';

/** 第二個位置參數是檔名；省略或 `-` 時讀 stdin。 */
const readInput = (file: string | undefined): string => fs.readFileSync(!file || file === '-' ? 0 : file, 'utf8');

const print = (out: string | object): void => {
  process.stdout.write(`${typeof out === 'string' ? out : JSON.stringify(out)}\n`);
};

/** 收子命令後面的參數，回傳結束碼；null 是還在跑（serve）。 */
type Command = (args: string[]) => number | null | Promise<number | null>;

const COMMANDS: Record<string, Command> = {
  new(args) {
    const { opts, lists } = parseArgs(args, { multi: ['source'] });
    if (opts.tutor !== undefined) assertBuiltInTutor(opts.tutor);
    const { title, mode, input, tone, tutor } = opts;
    print(createLesson({ title, mode, input, sources: lists.source, tone, tutor }));
    return 0;
  },
  plan(args) {
    const { positional: [folder, file] } = parseArgs(args);
    const dir = terminalLesson(folder);
    const text = readInput(file);
    terminalWriteSync(dir, (w) => w.blueprint(text));
    return 0;
  },
  async turn(args) {
    const { flags, positional: [folder, file] } = parseArgs(args, { flags: ['final', 'part'] });
    const dir = terminalLesson(folder);
    const { submitTurn } = await import('../server/classroom/turn.ts');
    print(submitTurn(dir, readInput(file), { final: flags.has('final'), part: flags.has('part') }));
    return 0;
  },
  async wait(args) {
    const { opts, positional: [folder] } = parseArgs(args);
    const dir = lessonDir(folder);
    const { waitForEvents } = await import('../server/classroom/terminal.ts');
    const after = Number(opts.after ?? 0);
    const timeout = opts.timeout === undefined ? undefined : Number(opts.timeout);
    if (!Number.isInteger(after) || after < 0) throw new LessonError('--after 要是 0 以上的整數');
    if (timeout !== undefined && !(timeout > 0)) throw new LessonError('--timeout 要是正數（秒）');
    const result = await waitForEvents(dir, after, timeout);
    if (!result) return 2;
    for (const event of result.events) print(event);
    print({ cursor: result.cursor });
    return 0;
  },
  async say(args) {
    const { positional: [folder, text = ''] } = parseArgs(args);
    const dir = terminalLesson(folder);
    const { sayTerminal } = await import('../server/classroom/terminal.ts');
    print({ seq: sayTerminal(dir, text).seq });
    return 0;
  },
  async tutor(args) {
    const { positional: [folder, tutor] } = parseArgs(args);
    const dir = terminalLesson(folder);
    const { setTutor } = await import('../server/classroom/terminal.ts');
    setTutor(dir, tutor);
    return 0;
  },
  async end(args) {
    const { positional: [folder] } = parseArgs(args);
    const dir = terminalLesson(folder);
    const { endLesson } = await import('../server/classroom/terminal.ts');
    print({ seq: endLesson(dir).seq });
    return 0;
  },
  async export(args) {
    const { positional: [folder] } = parseArgs(args);
    const dir = lessonDir(folder);
    const { checkTerminalReview, openReviews } = await import('../server/review/review.ts');
    terminalWriteSync(dir, () => checkTerminalReview(dir)); // 做不了的先說，不必等打包
    const { terminalPages } = await import('../server/terminal/pages.ts');
    const reviews = openReviews(await terminalPages());
    print(terminalWriteSync(dir, () => reviews.saveFromTerminal(dir)));
    return 0;
  },
  async serve(args) {
    const { opts, positional: [folder] } = parseArgs(args);
    const dir = terminalLesson(folder);
    const port = opts.port === undefined ? undefined : Number(opts.port);
    if (port !== undefined && (!Number.isInteger(port) || port < 1 || port > 65535)) throw new LessonError('--port 要是 1–65535 的整數');
    const { serve } = await import('../server/terminal/server.ts');
    const { url } = await serve(dir, { port });
    const { readApiKey } = await import('../server/classroom/image-key.ts');
    print(`ready ${url}`);
    // 這堂課的插圖用哪一種：有 key 生圖，沒有 key 由老師畫 SVG 場景
    print(`illustration ${readApiKey() ? 'gemini' : 'svg'}`);
    return null; // server 持續執行，收到訊號才結束
  },
  async stop(args) {
    const { positional: [folder] } = parseArgs(args);
    await stopServer(lessonDir(folder));
    return 0;
  },
};

/** 執行一個子命令，回傳結束碼；null 是還在跑。做不到時丟錯。 */
export async function run([name = '', ...args]: string[]): Promise<number | null> {
  if (!Object.hasOwn(COMMANDS, name)) throw new LessonError(USAGE);
  return COMMANDS[name](args);
}

/** 印給使用者看的原因；不是預期內的錯誤才附程式的呼叫位置。 */
export function reasonOf(e: unknown): string {
  if (e instanceof LessonError || e instanceof BrokenFile) return e.message;
  return e instanceof Error ? e.stack ?? e.message : String(e);
}
