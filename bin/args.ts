// 子命令的參數。
import { LessonError } from '../server/library/errors.ts';

export interface Args {
  /** `--key value`；同一個給兩次用後面的。 */
  opts: Partial<Record<string, string>>;
  /** 可以給很多次的 `--key value`。 */
  lists: Partial<Record<string, string[]>>;
  /** `--key`，後面沒有值的。 */
  flags: Set<string>;
  positional: string[];
}

/** multi 是可以給很多次的，flags 是後面沒有值的；不是 `--` 開頭的當位置參數。 */
export function parseArgs(argv: string[], { multi = [], flags = [] }: { multi?: string[]; flags?: string[] } = {}): Args {
  const out: Args = { opts: {}, lists: {}, flags: new Set(), positional: [] };
  const rest = [...argv];
  for (let arg = rest.shift(); arg !== undefined; arg = rest.shift()) {
    if (!arg.startsWith('--')) {
      out.positional.push(arg);
      continue;
    }
    const key = arg.slice(2);
    if (flags.includes(key)) {
      out.flags.add(key);
      continue;
    }
    const value = rest.shift();
    if (value === undefined) throw new LessonError(`${arg} 後面缺值`);
    if (multi.includes(key)) (out.lists[key] ??= []).push(value);
    else out.opts[key] = value;
  }
  return out;
}
