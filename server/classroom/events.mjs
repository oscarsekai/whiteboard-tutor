// 事件：學習者訊息、下課、等事件。
import path from 'node:path';
import { FILES, LessonError, withLockSync, withTerminalLock, readEvents, readCommands, readLessonHead, writeFileAtomic, appendEventLocked, assertBuiltInTutor, savePreferences } from '../library/store.mjs';
import { asksToWrite, quickTexts, ASK_KINDS, lessonLanguage, nonEmpty } from '../../shared/rules.ts';
import { hasEnded, latestTurn } from '../../shared/board/history.ts';
import { isLiveInteractive, stateProblem, valuesProblem } from '../../shared/board/interactive.ts';

const TYPES = ['chat', 'quick', 'choice', 'item', 'interactive', 'terminal'];

/**
 * 老師請學習者自己寫時，寫的內容要記下回答的是哪一回合；不算回答時回傳空物件。
 * forTurn 是白板頁說的回合（從請他寫的框送出才有）。不是最新一回合、那回合沒有請他寫，或已經有別的訊息時，照一般發問記。
 */
export function answerTo(forTurn, commands, events) {
  const last = commands.at(-1);
  const answered = events.some((e) => e.name === 'learner_said' && e.turn === forTurn);
  return asksToWrite(last) && last.turn === forTurn && !answered ? { forTurn } : {};
}

const TARGET_FIELDS = ['board', 'id', 'excerpt'];
/** 點到的那一塊：剛好三個欄位、都有內容；不合格丟 400。 */
function targetOf(target) {
  const ok = target && typeof target === 'object' && Object.keys(target).length === TARGET_FIELDS.length && TARGET_FIELDS.every((f) => nonEmpty(target[f]));
  if (!ok) throw new LessonError('target 要剛好是 {board, id, excerpt}，三個都不能是空的', { status: 400 });
  return { board: target.board, id: target.id, excerpt: target.excerpt };
}

/** 驗證學習者訊息，回傳要寫進事件的欄位；不合格丟 400。language 是這堂課的語言：快速回應只收它那幾句。 */
export function learnerMessage(body, commands, events, language) {
  const bad = (msg) => {
    throw new LessonError(msg, { status: 400 });
  };
  if (!TYPES.includes(body.type)) bad(`type 只能是 ${TYPES.join('、')}`);
  if (!nonEmpty(body.text)) bad('text 不能是空的');
  const ev = { name: 'learner_said', type: body.type, text: body.text };
  if (body.type === 'quick' && !quickTexts(language).includes(body.text)) bad(`quick 的 text 只能是 ${quickTexts(language).join('、')}`);
  if (body.type === 'chat' || body.type === 'interactive') Object.assign(ev, answerTo(body.forTurn, commands, events));
  if (body.type === 'choice') {
    if (!ASK_KINDS.includes(body.about)) bad(`choice 要帶 about（${ASK_KINDS.join('、')}）`);
    if (!Number.isInteger(body.forTurn)) bad('choice 要帶 forTurn');
    if (!Number.isInteger(body.optionIndex)) bad('choice 要帶 optionIndex');
    const offer = commands.find((c) => c.turn === body.forTurn && c.do === 'ask');
    if (!offer) bad(`第 ${body.forTurn} 回合沒有選項`);
    if (offer.about !== body.about) bad(`about 要跟第 ${body.forTurn} 回合的選項一致（${offer.about}）`);
    if (body.optionIndex < 0 || body.optionIndex >= offer.options.length) bad(`optionIndex 超出第 ${body.forTurn} 回合的選項數`);
    Object.assign(ev, { about: body.about, forTurn: body.forTurn, optionIndex: body.optionIndex });
  }
  if (body.type === 'item') ev.target = targetOf(body.target);
  if (body.type === 'interactive') {
    const target = targetOf(body.target);
    if (!isLiveInteractive(commands, target)) bad(`${target.board} 白板上的 ${target.id} 現在不是互動圖`);
    const problem = valuesProblem(body.values);
    if (problem) bad(`values ${problem}`);
    const wrong = stateProblem(body.state);
    if (wrong) bad(`state ${wrong}`);
    Object.assign(ev, { target, values: body.values, state: body.state.trim() });
  }
  return ev;
}

/** `POST /event`：檢查順序是 鎖 → 已下課（409）→ 格式（400）。 */
export async function postEvent(dir, body) {
  return withTerminalLock(dir, () => {
    if (hasEnded(readEvents(dir))) throw new LessonError('已經下課', { status: 409 });
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new LessonError('要是 JSON 物件', { status: 400 });
    let fields;
    if (body.name === 'lesson_ended') fields = { name: 'lesson_ended' };
    else if (body.name === 'learner_said') {
      if (body.type === 'terminal') throw new LessonError('terminal 只能由 say 寫入', { status: 400 });
      if (body.type === 'material') throw new LessonError('material 只能經由白板頁的上傳檔案、貼網址寫入', { status: 400 });
      fields = learnerMessage(body, readCommands(dir), readEvents(dir), lessonLanguage(readLessonHead(dir)));
    } else throw new LessonError('name 只能是 learner_said 或 lesson_ended', { status: 400 });
    if (typeof body.clientId === 'string') fields.clientId = body.clientId;
    return appendEventLocked(dir, fields);
  });
}

/** `say`：把終端輸入記成學習者訊息。 */
export function sayTerminal(dir, text) {
  if (!nonEmpty(text)) throw new LessonError('文字是空的');
  return withLockSync(dir, () => {
    if (hasEnded(readEvents(dir))) throw new LessonError('已經下課，不能再 say');
    // 終端機只有一個地方打字：還沒回答的話就算回答
    const commands = readCommands(dir);
    return appendEventLocked(dir, { name: 'learner_said', type: 'terminal', text, ...answerTo(latestTurn(commands), commands, readEvents(dir)) });
  });
}

/** `end`：寫一筆 lesson_ended；已經下課就回傳最後那筆。 */
export function endLesson(dir) {
  return withLockSync(dir, () => {
    const events = readEvents(dir);
    return hasEnded(events) ? events.findLast((e) => e.name === 'lesson_ended') : appendEventLocked(dir, { name: 'lesson_ended' });
  });
}

/** 終端機那邊換老師，只收內建的。 */
function changeTutorLocked(dir, tutor, clientId) {
  if (hasEnded(readEvents(dir))) throw new LessonError('已經下課', { status: 409 });
  assertBuiltInTutor(tutor);
  saveTutor(dir, tutor, typeof clientId === 'string' ? { clientId } : {});
}
/**
 * 換老師：lesson.json 記目前這位、事件留紀錄，並記成下一堂課的預設。開課時指定的一句話口吻由新選的老師取代。
 * 有沒有這位老師由呼叫的人先確認；拿到鎖之後呼叫。
 */
export function saveTutor(dir, tutor, extra = {}) {
  savePreferences({ tutor });
  const head = readLessonHead(dir);
  if (head.tutor === tutor && !head.tone) return;
  writeFileAtomic(path.join(dir, FILES.lesson), JSON.stringify({ ...head, tutor, tone: null }, null, 2) + '\n');
  appendEventLocked(dir, { name: 'tutor_changed', tutor, ...extra });
}
/** `POST /tutor`。 */
export const postTutor = (dir, body) => withTerminalLock(dir, () => changeTutorLocked(dir, body?.tutor, body?.clientId));
/** `tutor` 子命令。 */
export const setTutor = (dir, tutor) => withLockSync(dir, () => changeTutorLocked(dir, tutor));

const wakesWaiter = (e) => e.name === 'learner_said' || e.name === 'lesson_ended';

/**
 * `wait`：等 seq 大於 after 的事件。掃到學習者訊息或下課就回傳 `{events, cursor}`；
 * 只掃到其他事件時 cursor 照樣往前推。換老師不叫醒，跟著下一則學習者訊息一起回傳。逾時回傳 null。
 */
export async function waitForEvents(dir, after, timeoutSec) {
  const deadline = timeoutSec === undefined ? Infinity : Date.now() + timeoutSec * 1000;
  let cursor = after;
  const seen = [];
  for (;;) {
    const fresh = readEvents(dir).filter((e) => e.seq > cursor);
    if (fresh.length) {
      cursor = fresh[fresh.length - 1].seq;
      seen.push(...fresh.filter((e) => wakesWaiter(e) || e.name === 'tutor_changed'));
      if (seen.some(wakesWaiter)) return { events: seen, cursor };
    }
    if (Date.now() >= deadline) return null;
    await new Promise((r) => setTimeout(r, Math.min(100, Math.max(0, deadline - Date.now()))));
  }
}
