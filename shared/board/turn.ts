// 一整回合的檢查，與網頁上課時逐條的檢查。只有純函式：沒有副作用、不丟錯，問題用文字回傳；
// 歷史紀錄由呼叫端讀好傳進來。
import type { BoardCommand } from '../lesson.ts';
import { DEFAULT_LANGUAGE, isPicture, nonEmpty, type Language } from '../rules.ts';
import { applyToState, commandProblems, stateOf, WORD_LIMITS, type BoardState } from './commands.ts';
import { hasEnded, turnFor } from './history.ts';
import { INTERACTIVE, isInteractive, isPlaceholder } from './interactive.ts';
import type { SyntaxProblem } from './interactive-check.ts';
import { fieldsOf, PICTURE, type Fields } from './show.ts';

/** 互動圖的數量：都算 id；占位算進這回合，換成完整的互動圖才算進這堂課。 */
function interactiveCountProblems(history: Fields[], cmds: (Fields | null)[], turn: number): string[] {
  const ids = (list: (Fields | null)[]) => new Set(list.filter(isInteractive).map((c) => c?.id));
  const incoming = ids(cmds);
  if (!incoming.size) return [];
  const p: string[] = [];
  const mine = ids([...history.filter((c) => c.turn === turn), ...cmds]);
  if (mine.size > INTERACTIVE.perTurn) p.push(`一回合最多 ${INTERACTIVE.perTurn} 個互動圖（這回合用了 ${[...mine].join('、')}）`);
  const before = ids(history.filter((c) => !isPlaceholder(c)));
  if (new Set([...before, ...incoming]).size > INTERACTIVE.perLesson) {
    p.push(`一堂課最多 ${INTERACTIVE.perLesson} 個互動圖（已經用了 ${[...before].join('、')}），改寫這幾個可以`);
  }
  return p;
}

/** 插圖的數量與 key；這回合前面已經送出的也算。 */
function pictureCountProblems(history: Fields[], cmds: (Fields | null)[], hasImageKey: boolean, turn: number): string[] {
  const pics = cmds.filter(isPicture).length;
  if (!pics) return [];
  const p: string[] = [];
  const sent = history.filter((c) => c.turn === turn && isPicture(c)).length;
  // 沒有 key 時插圖一定生不出來：先擋下來，白板頁才不會出現「插圖沒畫成」
  if (!hasImageKey) p.push('沒有生圖 key，不能用 picture：改用 as:"sketch" 畫 SVG 場景（見 whiteboard-dsl.md）');
  if (sent + pics > PICTURE.perTurn) p.push(`一回合最多 ${PICTURE.perTurn} 張 picture（這回合 ${sent + pics} 張）`);
  const before = history.filter(isPicture).length;
  if (before + pics > PICTURE.perLesson) p.push(`一堂課最多 ${PICTURE.perLesson} 張 picture（已經有 ${before} 張）`);
  return p;
}

/** 這個結尾要先有題目；next 可有可無。 */
export const needsQuestion = (c: Fields | null | undefined): boolean => c?.do === 'ask' && (c.about === 'quiz' || c.about === 'write');

/** 網頁上課時的一條：history 含這回合已經寫好的指令，turn 是正在寫的回合。 */
export interface NextCommand { history: Fields[]; hasImageKey: boolean; turn: number; closing: boolean; language?: Language }

/** 已經接上語法檢查的逐條檢查。 */
export type CheckCommand = (o: NextCommand, c: unknown) => string[];

/** 逐條檢查，回傳這一條的問題。整回合才看得出來的（有沒有 ask、ask 之前有沒有題目）由呼叫端處理。 */
export function nextCommandProblems(o: NextCommand & { syntaxProblem: SyntaxProblem }, c: unknown): string[] {
  const { history, turn } = o;
  const one = [Array.isArray(c) ? null : fieldsOf(c)];
  const context = { part: false, closing: o.closing, limits: WORD_LIMITS[o.language ?? DEFAULT_LANGUAGE], syntaxProblem: o.syntaxProblem };
  return [
    ...commandProblems(c, stateOf(history, turn), context),
    ...pictureCountProblems(history, one, o.hasImageKey, turn),
    ...interactiveCountProblems(history, one, turn),
  ];
}

export interface TurnLesson {
  history: BoardCommand[];
  events: { name: string }[];
  hasBlueprint: boolean;
  /** 讀得到生圖 key。 */
  hasImageKey: boolean;
  syntaxProblem: SyntaxProblem;
}
export interface TurnKind { final: boolean; part?: boolean }

/** 現在能不能送這種回合。 */
function timingProblems({ history, events, hasBlueprint }: TurnLesson, { final, part }: TurnKind): string[] {
  const ended = hasEnded(events);
  const p: string[] = [];
  if (history.some((c) => c.closing)) p.push('已經送過收尾回合，不能再送任何回合');
  else if (final && !ended) p.push('還沒有下課（lesson_ended），不能送收尾回合；先執行 end');
  else if (!final && ended) p.push('已經下課，只能送收尾回合（turn --final）');
  if (!final && !hasBlueprint) p.push('還沒寫教案：先用 plan 寫好教案再送回合');
  if (final && part) p.push('--part 不能跟 --final 一起用：收尾回合一次送完');
  return p;
}

/** 回合要怎麼結尾：一般以 ask，前段不能有 ask，收尾要有講解。 */
function endingProblems(cmds: (Fields | null)[], state: BoardState, { final, part }: TurnKind): string[] {
  if (final) return cmds.some((c) => c?.do === 'say') ? [] : ['收尾回合至少要有一條 say'];
  const asks = cmds.flatMap((c, i) => (c?.do === 'ask' ? [i] : []));
  if (part) return asks.length ? [`第 ${asks[0] + 1} 條：--part 是回合的前段，ask 留到後段`] : [];
  if (!cmds.length) return [];
  const last = cmds.length - 1;
  const p = asks.filter((i) => i !== last).map((i) => `第 ${i + 1} 條：ask 只能放在回合最後`);
  if (asks.at(-1) !== last) p.push(`一般回合要以剛好一個 ask 結尾（第 ${cmds.length} 條不是）`);
  else if (needsQuestion(cmds[last]) && state.asked === null) {
    p.push(`about 是 ${cmds[last]?.about} 的回合要有題目：在 ask 之前加一條 place 是 question 的 note`);
  }
  return p;
}

/** 驗證整回合，回傳問題清單（每條寫出第幾條）。 */
export function turnProblems(lesson: TurnLesson, given: unknown[], { final, part = false }: TurnKind): string[] {
  const { history, hasImageKey, syntaxProblem } = lesson;
  const problems = timingProblems(lesson, { final, part });
  if (given.length === 0) problems.push('回合是空的');

  // 同一回合分兩段送時，前段的插圖、互動圖與題目也算進這回合
  const turn = turnFor(history, final);
  const state = stateOf(history, turn);
  const cmds = given.map(fieldsOf);
  cmds.forEach((c, i) => {
    const context = { part, closing: final, limits: WORD_LIMITS[DEFAULT_LANGUAGE], syntaxProblem };
    problems.push(...commandProblems(given[i], state, context).map((msg) => `第 ${i + 1} 條（${c?.do ?? '?'}）：${msg}`));
    // 格式錯的指令已經列進問題；能定位的仍記進狀態，後面的檢查才看得到它
    if (c && nonEmpty(c.id) && nonEmpty(c.board)) applyToState(state, c, true);
  });
  // 張數要整回合一起算，算完再說是哪幾條
  const linesOf = (test: (c: Fields | null) => boolean) => `第 ${cmds.flatMap((c, i) => (test(c) ? [i + 1] : [])).join('、')} 條（show）：`;
  problems.push(...pictureCountProblems(history, cmds, hasImageKey, turn).map((msg) => linesOf(isPicture) + msg));
  problems.push(...interactiveCountProblems(history, cmds, turn).map((msg) => linesOf(isInteractive) + msg));
  // 前段送的占位，要在同一回合收尾前換上完整的圖
  if (!part && !final) {
    for (const [id, block] of state.blocks) {
      if (block.placeholder) problems.push(`占位 ${id} 還沒換上：後段要用同一個 id 送完整的 play 或 sketch`);
    }
  }
  return [...problems, ...endingProblems(cmds, state, { final, part })];
}
