// 各家 agent 現在能用哪些模型：在檔案鎖裡問它自己的程式，不送提示詞。
import type { ModelOption } from '../../shared/lesson.ts';
import { lockedCommand } from './local.ts';
import { startLocked, type LockedProcess } from './locked-process.ts';
import { createRun } from './processes.ts';
import { agentById } from './sources/index.ts';
import type { AskModels } from './sources/source.ts';
import type { StoredSource } from './types.ts';

/** 問到的沿用多久。 */
const KEEP_MS = 10 * 60_000;

/** 執行一次，讀到看得懂的回答就停。中止、啟動不了、沒有回答時丟錯；都等程序真的結束才返回。 */
async function ask(root: string, source: StoredSource, how: AskModels, signal: AbortSignal): Promise<ModelOption[]> {
  const run = createRun(root);
  let running: LockedProcess | undefined;
  try {
    const { run: [command, ...first], ...where } = lockedCommand(root, source, run.dir);
    running = await startLocked(run, { ...where, command, args: [...first, ...how.args] }, signal);
    const { child, ended } = running;
    if (how.stdin) child.stdin?.write(how.stdin);
    else child.stdin?.end();
    child.stderr?.resume();
    let text = '';
    const answered = new Promise<ModelOption[]>((resolve) => {
      child.stdout?.setEncoding('utf8').on('data', (d: string) => {
        text += d;
        const models = how.stdin ? how.read(text) : null; // 不會自己結束的，回答一到就停
        if (models) resolve(models);
      });
    });
    const models = await Promise.race([answered, ended.then(({ error }) => {
      if (error) throw error;
      return signal.aborted ? null : how.read(text);
    })]);
    if (!models?.length) throw new Error(signal.aborted ? '等太久' : '看不懂它的回答');
    return models;
  } finally {
    await running?.stop();
    run.remove();
  }
}

/** 十分鐘內問過就用同一份，同時問的等同一次；問不到的不記，下次再問。 */
export function openModels(root: string, waitMs: number, closing: AbortSignal) {
  const kept = new Map<string, { at: number; list: Promise<ModelOption[] | null> }>();
  return (source: StoredSource): Promise<ModelOption[] | null> => {
    const agent = agentById(source.id);
    if (!agent) return Promise.resolve(null);
    const old = kept.get(source.id);
    if (old && Date.now() - old.at < KEEP_MS) return old.list;
    const entry = {
      at: Date.now(),
      list: ask(root, source, agent.models, AbortSignal.any([closing, AbortSignal.timeout(waitMs)])).catch((e): null => {
        process.stderr.write(`問不到 ${agent.name} 的模型清單：${e instanceof Error ? e.message : e}\n`);
        if (kept.get(source.id) === entry) kept.delete(source.id);
        return null;
      }),
    };
    kept.set(source.id, entry);
    return entry.list;
  };
}
