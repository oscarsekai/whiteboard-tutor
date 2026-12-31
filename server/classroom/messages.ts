// 學習者說的話：檢查，並整理成要寫進事件的欄位。首頁與終端機用同一份。
import type { z } from 'zod';
import { hasEnded } from '../../shared/board/history.ts';
import { isLiveInteractive, stateProblem, valuesProblem } from '../../shared/board/interactive.ts';
import { asksToWrite, quickTexts, type Language } from '../../shared/rules.ts';
import type { BoardCommand, LessonEvent } from '../../shared/schemas/records.ts';
import { chosenOption, learnerSaid, pointedAt } from '../../shared/schemas/terminal-requests.ts';
import { respondedIn } from '../library/catch-up.ts';
import { LessonError } from '../library/errors.ts';
import { readEvents } from '../library/store.ts';

/** 不合格式就丟 400，說明是第一條問題；給了 message 就一律用它。 */
export function mustFit<T>(schema: z.ZodType<T>, data: unknown, message?: string): T {
  const result = schema.safeParse(data);
  if (!result.success) throw new LessonError(message ?? result.error.issues[0].message, { status: 400 });
  return result.data;
}

/** 這堂課的事件；已經下課就丟 409。 */
export function eventsWhileOpen(dir: string): LessonEvent[] {
  const events = readEvents(dir);
  if (hasEnded(events)) throw new LessonError('已經下課', { status: 409 });
  return events;
}

/**
 * 老師請學習者自己寫時，寫的內容要記下回答的是哪一回合；不算回答時回傳空物件。
 * forTurn 是白板頁說的回合（從請他寫的框送出才有）。不是最新一回合、那回合沒有請他寫，或已經有別的訊息時，照一般發問記。
 */
export function answerTo(forTurn: unknown, commands: BoardCommand[], events: LessonEvent[]): { forTurn?: number } {
  const last = commands.at(-1);
  const answered = respondedIn(events, forTurn);
  return last && asksToWrite(last) && last.turn === forTurn && !answered ? { forTurn: last.turn } : {};
}

type Fields = Record<string, unknown>;
export type LearnerSaid = { name: 'learner_said'; type: string; text: string } & Fields;

/** 選的選項要真的存在。 */
function choiceFields(body: Fields, commands: BoardCommand[], bad: (message: string) => never): Fields {
  const { about, forTurn, optionIndex } = mustFit(chosenOption, body);
  const offer = commands.find((c) => c.turn === forTurn && c.do === 'ask');
  if (!offer) return bad(`第 ${forTurn} 回合沒有選項`);
  if (offer.about !== about) bad(`about 要跟第 ${forTurn} 回合的選項一致（${offer.about}）`);
  const count = Array.isArray(offer.options) ? offer.options.length : 0;
  if (optionIndex < 0 || optionIndex >= count) bad(`optionIndex 超出第 ${forTurn} 回合的選項數`);
  return { about, forTurn, optionIndex };
}

const targetOf = (body: Fields) => mustFit(pointedAt, body.target, 'target 要剛好是 {board, id, excerpt}，三個都不能是空的');

function interactiveFields(body: Fields, commands: BoardCommand[], bad: (message: string) => never): Fields {
  const target = targetOf(body);
  if (!isLiveInteractive(commands, target)) bad(`${target.board} 白板上的 ${target.id} 現在不是互動圖`);
  const problem = valuesProblem(body.values);
  if (problem) bad(`values ${problem}`);
  const wrong = stateProblem(body.state);
  if (wrong) bad(`state ${wrong}`);
  return { target, values: body.values, state: String(body.state).trim() };
}

/** 驗證學習者訊息，回傳要寫進事件的欄位；不合格丟 400。language 是這堂課的語言：快速回應只收它那幾句。 */
export function learnerMessage(body: Fields, commands: BoardCommand[], events: LessonEvent[], language: Language): LearnerSaid {
  const bad = (message: string): never => {
    throw new LessonError(message, { status: 400 });
  };
  const { type, text } = mustFit(learnerSaid, body);
  const said = { name: 'learner_said' as const, type, text };
  if (type === 'quick' && !quickTexts(language).includes(text)) bad(`quick 的 text 只能是 ${quickTexts(language).join('、')}`);
  const answer = type === 'chat' || type === 'interactive' ? answerTo(body.forTurn, commands, events) : {};
  if (type === 'choice') return { ...said, ...choiceFields(body, commands, bad) };
  if (type === 'item') return { ...said, target: targetOf(body) };
  if (type === 'interactive') return { ...said, ...answer, ...interactiveFields(body, commands, bad) };
  return { ...said, ...answer };
}
