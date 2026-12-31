// 一條白板指令的檢查，與「前面已經有什麼」的狀態。不丟錯，問題用文字回傳；除了 applyToState 都沒有副作用。
// 錯誤文字會送回去讓 AI 照著改，改一個字都會影響它改得對不對。
import { ASK_KINDS, asksToWrite, charCount, isQuestionNote, nonEmpty, type Language } from '../rules.ts';
import { matchBoard, parseBoard, type BoardElement } from './board.ts';
import { fieldsOf, wordsProblems, type Fields, type WordLimits } from './fields.ts';
import type { FigureContext } from './figures/figure.ts';
import { isPlaceholder } from './interactive.ts';
import { FIGURE_NAMES, showProblems } from './show.ts';

const COMMANDS = ['say', 'note', 'show', 'mark', 'rest', 'ask'];
const PLACES = ['body', 'question', 'recap'];
/** 每一種標法能用的顏色。 */
const MARK_COLORS: Record<string, string[]> = { marker: ['yellow', 'green'], ring: ['blue', 'red'] };
/** 照課程語言的字數上限。英文算字母，同樣的意思大約是中文的三倍。 */
export const WORD_LIMITS: Record<Language, WordLimits> = { 'zh-Hant': { words: 120, task: 60 }, en: { words: 360, task: 180 } };
const REST_MAX = 10;

/** 白板上的一塊：是哪一種、在哪塊白板、目前的板書（圖是 null）、是不是占位。 */
interface Block { do: unknown; place: unknown; board: unknown; root: BoardElement | null; placeholder: boolean }
/**
 * 送到這裡為止的樣子。blocks 照 id；boards 是每塊白板的標題。
 * 後面兩個只看 turn 這一回合：asked 是題目的 id；content 是最後新放上去的板書或圖在哪塊白板（今日重點和換掉舊內容的不算）。
 */
export interface BoardState { blocks: Map<unknown, Block>; boards: Map<unknown, unknown>; asked: unknown; content: unknown }

/** 把指令紀錄套用到狀態。 */
export function stateOf(commands: Fields[], turn: number): BoardState {
  const state: BoardState = { blocks: new Map(), boards: new Map(), asked: null, content: null };
  for (const c of commands) applyToState(state, c, c.turn === turn);
  return state;
}

/** 把這一條加進狀態；thisTurn 是這回合的。不丟錯。副作用：直接改傳進來的 state。 */
export function applyToState(state: BoardState, c: Fields, thisTurn: boolean): void {
  if (c.do !== 'note' && c.do !== 'show') return;
  if (!state.boards.has(c.board)) state.boards.set(c.board, c.title);
  if (thisTurn && isQuestionNote(c)) state.asked ??= c.id;
  else if (thisTurn && !state.blocks.has(c.id) && c.place !== 'recap') state.content = c.board;
  const root = c.do === 'note' ? parseBoard(String(c.html ?? '')).root : null;
  state.blocks.set(c.id, { do: c.do, place: c.place, board: c.board, root, placeholder: isPlaceholder(c) });
}

const oneOf = (field: string, allowed: string[], value: unknown): string =>
  `${field} 只能是 ${allowed.join('、')}，收到 ${JSON.stringify(value)}`;

/** 用同一個 id 換掉內容時，哪些要跟原來一樣。 */
function reuseProblems(c: Fields, prev: Block): string[] {
  if (isQuestionNote(c)) return [`id ${c.id} 已經用過，每一題都要用新的 id`];
  if (prev.do === c.do && prev.board === c.board && (c.do !== 'note' || prev.place === c.place)) return [];
  const was = `${prev.board} 白板上的 ${prev.do}${prev.place ? `（place 是 ${prev.place}）` : ''}`;
  return [`id ${c.id} 已經是 ${was}，再出現時 do、board${prev.place ? '、place' : ''} 都要一樣`];
}

/** note 與 show 共用的：id、board、title。 */
function placedProblems(c: Fields, state: BoardState): string[] {
  const p: string[] = [];
  if (!nonEmpty(c.id)) p.push('缺少 id（這塊內容的名字）');
  if (c.title !== undefined && !nonEmpty(c.title)) p.push('title 要是非空字串');
  if (!nonEmpty(c.board)) return [...p, '缺少 board（放在哪一塊白板）'];
  const title = state.boards.get(c.board);
  if (!state.boards.has(c.board)) {
    if (c.title === undefined) p.push(`白板 ${c.board} 第一次出現，要帶 title`);
  } else if (c.title !== undefined && c.title !== title) p.push(`白板 ${c.board} 的 title 要跟第一次一樣（「${title}」）`);
  const prev = nonEmpty(c.id) ? state.blocks.get(c.id) : undefined;
  return prev ? [...p, ...reuseProblems(c, prev)] : p;
}

/** 題目：每回合一塊，放在這回合其他板書和圖之後、同一塊白板上；收尾回合不能有。 */
function questionOrderProblems(c: Fields, state: BoardState, closing: boolean): string[] {
  if (isQuestionNote(c)) {
    if (closing) return ['收尾回合不能有題目（place 是 question）'];
    if (state.asked !== null) return [`一回合只能有一塊題目（這回合已經有 ${state.asked}）`];
    const elsewhere = state.content !== null && state.content !== c.board;
    return elsewhere ? [`題目的 board 要跟這回合最後一塊板書或圖一樣（${state.content}）`] : [];
  }
  const adds = (c.do === 'show' || c.place === 'body') && !state.blocks.has(c.id);
  return state.asked !== null && adds ? ['題目後面不能再放新的板書或圖，要放在題目之前'] : [];
}

function noteProblems(c: Fields, state: BoardState, closing: boolean): string[] {
  if (typeof c.place !== 'string' || !PLACES.includes(c.place)) return [oneOf('place', PLACES, c.place)];
  const board = typeof c.html === 'string' ? parseBoard(c.html).problems : ['note 要有 html（板書內容）'];
  const empty = isQuestionNote(c) && !nonEmpty(c.html) ? ['題目不能是空的'] : [];
  return [...placedProblems(c, state), ...questionOrderProblems(c, state, closing), ...board, ...empty];
}

function markProblems(c: Fields, state: BoardState): string[] {
  const p: string[] = [];
  const colors = Object.hasOwn(MARK_COLORS, String(c.with)) ? MARK_COLORS[String(c.with)] : null;
  if (!colors) p.push(oneOf('with', Object.keys(MARK_COLORS), c.with));
  else if (typeof c.color !== 'string' || !colors.includes(c.color)) p.push(oneOf(`with 是 ${c.with} 時，color`, colors, c.color));
  if (!nonEmpty(c.words)) p.push('缺少 words（要標的字）');
  const target = state.blocks.get(c.on);
  if (!nonEmpty(c.on)) p.push('缺少 on（要標哪一塊板書的 id）');
  else if (!target) p.push(`on 指的 ${c.on} 要是排在前面的 note（同一回合前面或更早的回合）`);
  else if (!target.root) p.push(`on 指的 ${c.on} 是 ${target.do}，只能標 note`);
  else if (nonEmpty(c.words) && !matchBoard(target.root, c.words)) p.push(`在 ${c.on} 找不到要標的字「${c.words}」`);
  return p;
}

function askProblems(c: Fields, limits: WordLimits): string[] {
  if (typeof c.about !== 'string' || !ASK_KINDS.includes(c.about)) return [oneOf('about', ASK_KINDS, c.about)];
  const p: string[] = [];
  const writes = asksToWrite(c);
  const [min, max] = writes ? [1, 2] : [2, 3];
  if (!Array.isArray(c.options) || c.options.length < min || c.options.length > max) {
    p.push(`about 是 ${c.about} 時 options 要 ${min}–${max} 個${writes ? '，放寫不出來時的退路，例如「先給我提示」' : ''}`);
  } else if (!c.options.every(nonEmpty)) p.push('options 的每一項都要是非空字串');
  if (c.task === undefined) return p;
  if (!writes) p.push('task 只有 about 是 write 時能用');
  else if (!nonEmpty(c.task)) p.push('task 要是非空字串，寫出要學習者寫什麼');
  else if (charCount(c.task) > limits.task) p.push(`task 最多 ${limits.task} 字（${charCount(c.task)} 字）`);
  return p;
}

const restProblems = ({ seconds }: Fields): string[] => {
  const ok = typeof seconds === 'number' && Number.isFinite(seconds) && seconds >= 0 && seconds <= REST_MAX;
  return ok ? [] : [`seconds 要是 0 到 ${REST_MAX} 的數字，收到 ${JSON.stringify(seconds)}`];
};

/** 檢查一條指令要知道的事；closing 是收尾回合。 */
export interface CommandContext extends Omit<FigureContext, 'prev'> { closing: boolean }

/** 一條指令哪裡不合格；state 是排在它前面的。 */
export function commandProblems(given: unknown, state: BoardState, { closing, ...context }: CommandContext): string[] {
  const { limits } = context;
  const c = Array.isArray(given) ? null : fieldsOf(given);
  if (!c) return ['要是一個 JSON 物件'];
  switch (c.do) {
    case 'say':
      return wordsProblems('say ', c.words, limits);
    case 'note':
      return noteProblems(c, state, closing);
    case 'show': {
      const { as } = c;
      if (typeof as !== 'string' || !FIGURE_NAMES.includes(as)) return [oneOf('as', FIGURE_NAMES, as)];
      const show = showProblems({ ...c, as }, { ...context, prev: state.blocks.get(c.id) });
      return [...placedProblems(c, state), ...questionOrderProblems(c, state, closing), ...show];
    }
    case 'mark':
      return markProblems(c, state);
    case 'rest':
      return restProblems(c);
    case 'ask':
      return closing ? ['收尾回合不能有 ask'] : askProblems(c, limits);
    default:
      return [oneOf('do', COMMANDS, c.do)];
  }
}
