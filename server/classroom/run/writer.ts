// 寫一回合：老師寫好一條就檢查並存一條；不合格的先擱著，等這次輸出結束再請老師只重寫那一條。
import type { LessonWriter } from '../../library/store.ts';
import type { BoardCommand, Language } from '../../../shared/lesson.ts';
import { asksToWrite, escapeHtml, isQuestionNote, nonEmpty } from '../../../shared/rules.ts';
import { nextInTurn } from '../../../shared/board/history.ts';
import { needsQuestion } from '../../../shared/board/turn.ts';
import { checkNextCommand } from '../turn.ts';

/** 同一條最多重寫幾次、一回合合計最多幾次；補題目也算進合計。 */
const FIX_PER_LINE = 2;
const FIX_PER_TURN = 3;
/** 老師漏寫、由程式補上白板的字。 */
const TEXTS: Record<Language, { next: string[]; write: string; quiz: string }> = {
  'zh-Hant': { next: ['繼續', '換個方式講'], write: '寫下你的想法', quiz: '請選一個答案' },
  en: { next: ['Continue', 'Explain it another way'], write: 'Write down your thinking', quiz: 'Pick an answer' },
};

const NO_QUESTION = '這回合還沒有題目。只輸出一條 place 是 question 的 note，把題目寫在這回合最後那塊白板上；原本的 ask 不用再寫';

export interface TurnWriterOptions {
  /** 拿到這堂課的寫入鎖再做 act。 */
  write(act: (w: Pick<LessonWriter, 'commands'>) => void): Promise<void>;
  /** 課名；整堂課還沒有白板、又要由程式補題目時，拿來當白板的標題。 */
  title: string;
  language: Language;
  /** 目前為止的指令；寫好的會接在後面。 */
  commands: BoardCommand[];
  turn: number;
  closing: boolean;
  hasImageKey: boolean;
  signal: AbortSignal;
  onCommand(command: BoardCommand, index: number): void;
  /** 請老師只重寫一條，回傳它給的那一行；沒給時空字串。 */
  fix(line: string, problems: string[]): Promise<string>;
}

/** missing：這一條本身合格，只差前面沒有題目。 */
type Outcome = { ok: true } | { ok: false; problems: string[]; missing?: Fields };
type Fields = Record<string, unknown>;

/** 一行的內容；不是 JSON 物件時 null。 */
function parseLine(line: string): Fields | null {
  try {
    const c: unknown = JSON.parse(line);
    return typeof c === 'object' && c !== null && !Array.isArray(c) ? { ...c } : null;
  } catch {
    return null;
  }
}
/** 這個欄位的文字，跳脫字元都解開；沒有或空白時 null。壞掉的 JSON 也盡量從原文讀出來。 */
function fieldOf(line: string, name: string): string | null {
  const written = parseLine(line);
  const raw = written ? undefined : new RegExp(`"${name}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)+)"`).exec(line)?.[1];
  // 跳脫字元本身就寫錯的（例如 \x）解不開，用原文
  const value = written ? written[name] : raw && (parseLine(`{"text":"${raw}"}`)?.text ?? raw);
  return typeof value === 'string' && nonEmpty(value) ? value : null;
}

export function createTurnWriter(o: TurnWriterOptions) {
  const held: string[] = [];
  const dropped = new Set<string>();
  /** 帶著標題的那一條被跳過的白板：下一條沿用它的標題。 */
  const titles = new Map<string, string>();
  let questionDropped = false;
  let noise = '';
  let rejected = '';
  let fixes = 0;
  let wrote = false; // 這次有沒有寫出東西；重試時前一次寫的不算
  const mine = () => o.commands.filter((c) => c.turn === o.turn);
  const complete = (): boolean => mine().some((c) => c.do === 'ask');
  /** 有講解或板書；只有 ask、rest 的不算。 */
  const hasContent = (): boolean => mine().some((c) => c.do !== 'ask' && c.do !== 'rest');
  const hasQuestion = (): boolean => mine().some(isQuestionNote);

  async function append(fields: Fields): Promise<void> {
    await o.write((w) => {
      if (o.signal.aborted) return;
      const command: BoardCommand = { do: '', ...fields, turn: o.turn, n: nextInTurn(o.commands, o.turn), closing: o.closing };
      w.commands([command]);
      o.commands.push(command);
      wrote = true;
      o.onCommand(command, o.commands.length);
    });
  }

  /** 新白板沒寫標題，而帶著標題的那一條被跳過了：補上。 */
  function withLostTitle(c: Fields): Fields {
    const { board } = c;
    if (typeof board !== 'string' || c.title !== undefined || o.commands.some((old) => old.board === board)) return c;
    const title = titles.get(board);
    return title === undefined ? c : { ...c, title };
  }

  async function accept(line: string): Promise<Outcome> {
    const written = parseLine(line);
    if (!written) return { ok: false, problems: ['不是合法的 JSON 物件，一條指令要在同一行寫完'] };
    const c = withLostTitle(written);
    const { commands: history, hasImageKey, turn, closing, language } = o;
    const problems: string[] = checkNextCommand({ history, hasImageKey, turn, closing, language }, c);
    if (problems.length) return { ok: false, problems };
    if (needsQuestion(c) && !hasQuestion()) return { ok: false, problems: [NO_QUESTION], missing: c };
    // 沒有內容可以選的不留：存下來就收不回，重試時會變成空白板加選項
    if (c.do === 'ask' && !hasContent()) rejected += `${line}\n`;
    else await append(c);
    return { ok: true };
  }

  /** 老師沒寫題目時由程式做一塊，讓學習者照常作答。 */
  function questionFor(ask: Fields): Fields {
    const turn = mine();
    const wordsOf = (c: BoardCommand): unknown[] => {
      if (c.do === 'say') return [c.words];
      return Array.isArray(c.walk) ? c.walk.map((s: { words?: unknown }) => s.words) : [];
    };
    const said = turn.flatMap(wordsOf).at(-1);
    const text = [said, ask.task].find(nonEmpty) ?? TEXTS[o.language][asksToWrite(ask) ? 'write' : 'quiz'];
    const used = (list: BoardCommand[]) => {
      const placed = list.filter((c) => c.board !== undefined);
      return (placed.findLast((c) => c.place !== 'recap') ?? placed.at(-1))?.board;
    };
    const board = used(turn) ?? used(o.commands);
    const taken = new Set(o.commands.map((c) => c.id));
    let id = `question-${o.turn}`;
    for (let n = 2; taken.has(id); n++) id = `question-${o.turn}-${n}`;
    const where = board === undefined ? { board: 'board-1', title: o.title } : { board };
    return { do: 'note', id, ...where, place: 'question', html: `<p>${escapeHtml(String(text))}</p>` };
  }

  /** 先請老師補一次；補不成就用程式做的。之後 ask 就能存了。 */
  async function addQuestion(line: string, problems: string[], ask: Fields): Promise<void> {
    if (!questionDropped && fixes < FIX_PER_TURN) {
      fixes += 1;
      const reply = await o.fix(line, problems);
      if (o.signal.aborted) return;
      if (isQuestionNote(parseLine(reply))) await accept(reply);
    }
    if (!hasQuestion()) await append(questionFor(ask));
  }

  /** 這條引用的那一塊，有一次寫入被跳過了。 */
  const pointsToDropped = (line: string): boolean => {
    const on = parseLine(line)?.on;
    return typeof on === 'string' && dropped.has(on);
  };

  return {
    /** ask 寫好了，這回合不用再叫老師。 */
    complete,
    /** 老師輸出的一行。空行、程式碼框、說明文字略過。 */
    async line(raw: string): Promise<void> {
      const line = raw.trim();
      if (!line || o.signal.aborted) return;
      if (!line.startsWith('{')) {
        if (!line.startsWith('```')) noise += `${line}\n`;
        return;
      }
      if (complete()) return; // ask 之後的不算這一回合
      if (held.length) held.push(line);
      else if (!(await accept(line)).ok) held.push(line);
    },
    /** 這次輸出結束：重寫擱著的，補上缺少的題目與 ask。written 是這回合寫成了沒有；said 是老師寫了、但不能用的東西。 */
    async finish(): Promise<{ written: boolean; said: string }> {
      while (held.length && !complete() && !o.signal.aborted) {
        const original = held.shift() ?? '';
        const id = fieldOf(original, 'id');
        let line = original;
        let result = await accept(line);
        // 引用的東西跳過了，重寫這一條也沒有用
        const fixable = !pointsToDropped(original);
        for (let tries = 0; fixable && tries < FIX_PER_LINE && fixes < FIX_PER_TURN; tries++) {
          if (result.ok || result.missing || o.signal.aborted) break;
          fixes += 1;
          line = (await o.fix(line, result.problems)) || line;
          result = await accept(line);
        }
        if (!result.ok && result.missing && !o.signal.aborted) {
          await addQuestion(line, result.problems, result.missing);
          result = await accept(line);
        }
        if (o.signal.aborted) break;
        if (result.ok) {
          // 後面的指令用的是原本的名字，不是重寫時換的
          if (id) dropped.delete(id);
          continue;
        }
        rejected += `${original}\n`;
        if (id) dropped.add(id);
        if (fieldOf(original, 'place') === 'question') questionDropped = true;
        const [board, title] = [fieldOf(original, 'board'), fieldOf(original, 'title')];
        if (board && title && !titles.has(board)) titles.set(board, title);
      }
      const written = complete() || (wrote && hasContent());
      if (written && !o.closing && !complete()) await append({ do: 'ask', about: 'next', options: TEXTS[o.language].next });
      return { written, said: (noise || rejected).trim() };
    },
  };
}
