// `turn`：送出一回合前的驗證與寫入。整回合只要一條不合格就整批拒收。
// 白板指令的規則在 shared/board；這裡把檢查程式語法的功能接上去，上課流程、終端機、AI 的格式測試用同一份。
import { nextInTurn, turnFor } from '../../shared/board/history.ts';
import { nextCommandProblems, turnProblems, type CheckCommand, type TurnKind, type TurnLesson } from '../../shared/board/turn.ts';
import { LessonError } from '../library/errors.ts';
import { readBlueprint, readCommands, readEvents } from '../library/store.ts';
import { terminalWriteSync } from '../library/writes.ts';
import { readApiKey } from './image-key.ts';
import { syntaxProblem } from './syntax.ts';

/** 逐條檢查（網頁上課、格式測試），回傳這一條的問題。 */
export const checkNextCommand: CheckCommand = (o, c) => nextCommandProblems({ ...o, syntaxProblem }, c);

/** 驗證整回合，回傳問題清單。 */
export const checkTurn = (lesson: Omit<TurnLesson, 'syntaxProblem'>, cmds: unknown[], kind: TurnKind): string[] =>
  turnProblems({ ...lesson, syntaxProblem }, cmds, kind);

function parseLines(input: string): { cmds: unknown[]; problems: string[] } {
  const cmds: unknown[] = [];
  const problems: string[] = [];
  input.split(/\r?\n/).filter((l) => l.trim()).forEach((line, i) => {
    try {
      cmds.push(JSON.parse(line));
    } catch {
      problems.push(`第 ${i + 1} 條：不是合法的 JSON`);
      cmds.push(null);
    }
  });
  return { cmds, problems };
}

/**
 * `turn`：拿鎖、依檔案現況驗證、補上 turn／n／closing 後一次寫完。
 * part：只送這回合的前段（文字先出），同一回合的下一次 turn 接著寫，直到以 ask 收尾。
 */
export function submitTurn(dir: string, input: string, { final = false, part = false } = {}): { turn: number; count: number; part?: true } {
  const { cmds, problems: parseProblems } = parseLines(input);
  return terminalWriteSync(dir, (w) => {
    const history = readCommands(dir);
    const lesson = { history, events: readEvents(dir), hasBlueprint: readBlueprint(dir) !== null, hasImageKey: Boolean(readApiKey()) };
    const problems = parseProblems.length ? parseProblems : checkTurn(lesson, cmds, { final, part });
    if (problems.length) throw new LessonError(`整回合拒收：\n- ${problems.join('\n- ')}`);
    const turn = turnFor(history, final);
    const start = nextInTurn(history, turn);
    w.commands(cmds.map((c, i) => ({ ...Object(c), turn, n: start + i, closing: final })));
    return { turn, count: cmds.length, ...(part ? { part: true as const } : {}) };
  });
}
