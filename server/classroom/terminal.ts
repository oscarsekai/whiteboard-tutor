// 終端機上課時收的事件：學習者訊息、下課、換老師，以及等事件。
import { hasEnded, latestTurn } from '../../shared/board/history.ts';
import { lessonLanguage, nonEmpty } from '../../shared/rules.ts';
import type { LessonEvent } from '../../shared/schemas/records.ts';
import { eventRequest, tutorRequest } from '../../shared/schemas/terminal-requests.ts';
import { LessonError } from '../library/errors.ts';
import { assertBuiltInTutor } from '../library/preferences.ts';
import { readCommands, readEvents, readLessonHead, type LessonWriter } from '../library/store.ts';
import { terminalWrite, terminalWriteSync } from '../library/writes.ts';
import { answerTo, learnerMessage, mustFit } from './messages.ts';
import { saveTutor } from './tutor.ts';

const onlyIf = (clientId: string | undefined): { clientId?: string } => (clientId === undefined ? {} : { clientId });

/** `POST /event`：檢查順序是 鎖 → 已下課（409）→ 格式（400）。 */
export const postEvent = (dir: string, body: unknown): Promise<LessonEvent> => terminalWrite(dir, (w) => {
  if (hasEnded(readEvents(dir))) throw new LessonError('已經下課', { status: 409 });
  const { name, clientId, ...said } = mustFit(eventRequest, body);
  if (name === 'lesson_ended') return w.event({ name, ...onlyIf(clientId) });
  if (said.type === 'terminal') throw new LessonError('terminal 只能由 say 寫入', { status: 400 });
  if (said.type === 'material') throw new LessonError('material 只能經由白板頁的上傳檔案、貼網址寫入', { status: 400 });
  const fields = learnerMessage(said, readCommands(dir), readEvents(dir), lessonLanguage(readLessonHead(dir)));
  return w.event({ ...fields, ...onlyIf(clientId) });
});

/** `say`：把終端輸入記成學習者訊息。 */
export function sayTerminal(dir: string, text: string): LessonEvent {
  if (!nonEmpty(text)) throw new LessonError('文字是空的');
  return terminalWriteSync(dir, (w) => {
    const events = readEvents(dir);
    if (hasEnded(events)) throw new LessonError('已經下課，不能再 say');
    // 終端機只有一個地方打字：還沒回答的話就算回答
    const commands = readCommands(dir);
    return w.event({ name: 'learner_said', type: 'terminal', text, ...answerTo(latestTurn(commands), commands, events) });
  });
}

/** `end`：寫一筆 lesson_ended；已經下課就回傳最後那筆。 */
export const endLesson = (dir: string): LessonEvent => terminalWriteSync(dir, (w) => {
  const events = readEvents(dir);
  const last = hasEnded(events) ? events.findLast((e) => e.name === 'lesson_ended') : undefined;
  return last ?? w.event({ name: 'lesson_ended' });
});

/** 終端機那邊換老師，只收內建的。 */
const changeTutor = (dir: string, tutor: unknown, clientId?: string) => (w: LessonWriter): void => {
  if (hasEnded(readEvents(dir))) throw new LessonError('已經下課', { status: 409 });
  assertBuiltInTutor(tutor);
  saveTutor(dir, w, tutor, onlyIf(clientId));
};
/** `POST /tutor`。 */
export function postTutor(dir: string, body: unknown): Promise<void> {
  const { tutor, clientId } = tutorRequest.parse(body);
  return terminalWrite(dir, changeTutor(dir, tutor, typeof clientId === 'string' ? clientId : undefined));
}
/** `tutor` 子命令。 */
export const setTutor = (dir: string, tutor: unknown): void => terminalWriteSync(dir, changeTutor(dir, tutor));

const wakesWaiter = (e: LessonEvent): boolean => e.name === 'learner_said' || e.name === 'lesson_ended';

/**
 * `wait`：等 seq 大於 after 的事件。掃到學習者訊息或下課就回傳 `{events, cursor}`；
 * 只掃到其他事件時 cursor 照樣往前推。換老師不叫醒，跟著下一則學習者訊息一起回傳。逾時回傳 null。
 */
export async function waitForEvents(
  dir: string, after: number, timeoutSec: number | undefined,
): Promise<{ events: LessonEvent[]; cursor: number } | null> {
  const deadline = timeoutSec === undefined ? Infinity : Date.now() + timeoutSec * 1000;
  let cursor = after;
  const seen: LessonEvent[] = [];
  for (;;) {
    const fresh = readEvents(dir).filter((e) => e.seq > cursor);
    cursor = fresh.at(-1)?.seq ?? cursor;
    seen.push(...fresh.filter((e) => wakesWaiter(e) || e.name === 'tutor_changed'));
    if (fresh.length && seen.some(wakesWaiter)) return { events: seen, cursor };
    if (Date.now() >= deadline) return null;
    await new Promise((r) => setTimeout(r, Math.min(100, Math.max(0, deadline - Date.now()))));
  }
}
