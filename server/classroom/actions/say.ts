// 學習者說的話：作答、發問、重試、結束、再繼續上。
import type { Checks } from './checks.ts';
import { adoptedWhen, mustBeOpen, unconfirmedOf } from './checks.ts';
import type { Room } from './room.ts';
import type { Run } from '../run/index.ts';
import { fail, newTurn } from './state.ts';
import { learnerMessage } from '../messages.ts';
import { FlowProblem } from '../problem.ts';
import { troubleWith } from '../trouble.ts';
import { isQuestion } from '../../library/catch-up.ts';
import type { HomeRecord, LessonFiles } from '../../library/index.ts';
import type { LessonWriter } from '../../library/store.ts';
import { latestTurn, openTurn } from '../../../shared/board/history.ts';
import type { LearnerEvent, LessonStatus } from '../../../shared/lesson.ts';
import { DONT_KNOW } from '../../../shared/rules.ts';

type Of<K extends LearnerEvent['kind']> = Extract<LearnerEvent, { kind: K }>;
/** 按下的那一刻在寫的、在排的。 */
interface Pressed { run: Run | undefined; queued: boolean }

const nothingToRetry = (f: LessonFiles): boolean =>
  (f.status === 'ready' && !f.owesTurn) || (f.status === 'done' && !f.home?.closeFailed);
const lastSeqOf = (f: LessonFiles): number => f.events.at(-1)?.seq ?? 0;

/** 記下學習者說的並讓老師開始寫，兩件事同一步存好：中間終端機插不進來。在網頁寫入裡呼叫。 */
export function recordWith({ state }: Pick<Room, 'state'>) {
  return (
    w: LessonWriter, now: LessonFiles, fields: { name: string } & Record<string, unknown>,
    change: (h: HomeRecord) => Partial<HomeRecord> = () => ({}),
  ): number => {
    const { id } = now.head;
    if (now.status === 'done') { // 再繼續上
      if (state.tryReview(id)) state.save(id, { hasReview: true }); // 收尾之後才畫好的插圖也留在上一次的複習包裡
      w.event({ name: 'lesson_reopened' });
    }
    const event = w.event(fields);
    state.save(id, (h) => ({ ...(h.phase === 'writing' ? {} : newTurn()), ...change(h) }));
    return event.seq;
  };
}

export function sayActions(room: Room, checks: Checks) {
  const { library, teachers, queue, state, runs, slowCheck } = room;
  const { save, settle, finishLesson } = state;
  const { adopt, blockTerminal, mustConfirm, mustHaveTeacher, mustHold, write } = checks;
  const record = recordWith(room);

  function reopen(id: string, f: LessonFiles): number {
    if (f.status !== 'done') throw new FlowProblem(409, 'bad_status', '這堂課還沒上完');
    save(id, { reopened: true });
    return lastSeqOf(f);
  }

  async function end(id: string, f: LessonFiles): Promise<number> {
    if (f.status === 'done' && f.home?.reopened) { // 再繼續上之後沒有發問就結束：還是上完了
      save(id, { reopened: false });
      return lastSeqOf(f);
    }
    if (f.status === 'closing') return lastSeqOf(f); // 另一個分頁已經按了
    if (!['ready', 'writing', 'interrupted'].includes(f.status)) throw new FlowProblem(409, 'bad_status', '現在不能結束這堂課');
    const problem = await troubleWith(teachers, f.home?.teacher);
    await queue.halt(id);
    const seq = await write(id, (w) => {
      const event = w.event({ name: 'lesson_ended' });
      save(id, { phase: 'closing', queued: !problem, turn: null, error: null, writerPid: process.pid });
      return event.seq;
    }).catch((e) => {
      settle(id, 'stopped'); // 已經停掉卻寫不進去：不能留在「正在寫」
      throw e;
    });
    if (problem) finishLesson(id, library.read(id).home?.handledSeq ?? 0, fail('teacher_unavailable', problem.reason));
    else runs.schedule(id);
    return seq;
  }

  /** 重試時從哪裡開始。 */
  function phaseAgain(status: LessonStatus, written: boolean): HomeRecord['phase'] {
    if (status === 'preparing' || status === 'not_ready') return written ? 'writing' : 'preparing';
    return status === 'closing' || status === 'done' ? 'closing' : 'writing';
  }
  async function retry(id: string, f: LessonFiles, pressed: Pressed): Promise<number> {
    const lastSeq = lastSeqOf(f);
    // 按下之後老師已經重新開始，或另一個分頁按了結束：不要把新的停掉
    const run = runs.get(id);
    if ((run && run !== pressed.run) || (queue.isWaiting(id) && !pressed.queued)) return lastSeq;
    if (nothingToRetry(f)) throw new FlowProblem(409, 'bad_status', '沒有需要重試的');
    if (f.home?.error?.code === 'review_failed') {
      finishLesson(id, f.home.handledSeq); // 重點整理寫好了，只差複習包
      return lastSeq;
    }
    await queue.halt(id);
    const restarted = await write(id, (_, now) => {
      if (nothingToRetry(now)) return false; // 停的時候剛好寫完了
      const open = now.owesTurn ? openTurn(now.commands) : 0; // 終端機只寫了前段的回合，從後面接著寫
      save(id, {
        phase: phaseAgain(f.status, now.commands.length > 0), queued: true, error: null, closeFailed: false, writerPid: process.pid,
        ...(open ? { turn: { index: open, kind: 'turn', from: now.home?.handledSeq ?? 0, upTo: lastSeq } } : {}),
      });
      return true;
    });
    if (restarted) runs.schedule(id);
    return lastSeq;
  }

  function answerFields(body: Of<'answer'>, { commands, events, status, head }: LessonFiles): Record<string, unknown> {
    const latest = latestTurn(commands);
    const offer = commands.find((c) => c.turn === body.turn && c.do === 'ask');
    const answered = events.some((e) => isQuestion(e) && e.turn === latest);
    if (body.turn !== latest || answered) throw new FlowProblem(409, 'answered', '這一題已經答過了');
    if (status !== 'ready' || !offer) throw new FlowProblem(409, 'bad_status', '現在不能回答這一題');
    if (body.dontKnow) return { type: 'quick', text: DONT_KNOW[head.language] };
    const options = Array.isArray(offer.options) ? offer.options.map(String) : [];
    const { optionIndex } = body;
    return { type: 'choice', text: options[optionIndex ?? -1] ?? '', about: offer.about, forTurn: body.turn, optionIndex };
  }
  /** 作答或發問。 */
  async function say(id: string, body: Of<'answer'> | Of<'ask'>): Promise<number> {
    // 檢查和寫入在同一個鎖裡一次做完：兩個分頁同時送，只有一個會成功
    const seq = await write(id, (w, now) => {
      const { commands, events, head } = now;
      const clientId = body.clientId ? { clientId: body.clientId } : {};
      const fields = body.kind === 'answer' ? answerFields(body, now) : body;
      if (body.kind === 'ask') mustBeOpen(now, '發問');
      const said = learnerMessage({ ...fields }, commands, events, head.language);
      // 記下來才發現放不下的話，這堂課會卡在這一回合
      if (body.kind === 'ask') mustHold(now, now.home?.materials ?? [], said);
      return record(w, now, { ...said, ...clientId });
    });
    runs.wake(id);
    return seq;
  }

  return {
    /** confirmed：學習者已經知道老師讀不到從終端機收下的一些教材，還是要繼續。 */
    async post(id: string, body: LearnerEvent, confirmed = false): Promise<number> {
      const opened = library.read(id);
      blockTerminal(opened);
      if (body.kind === 'wait') {
        runs.get(id)?.keepWaiting();
        return lastSeqOf(opened);
      }
      if (body.kind === 'end' || body.kind === 'reopen') {
        return queue.inOrder(id, async () => {
          const f = await adopt(id);
          return body.kind === 'end' ? end(id, f) : reopen(id, f);
        });
      }
      const pressed = { run: runs.get(id), queued: queue.isWaiting(id) };
      return slowCheck.during(id, {
        first: () => adopt(id),
        async wait(f, test) {
          const teacher = f.home?.teacher;
          if (teacher && !(await troubleWith(teachers, teacher))) await test(teacher, unconfirmedOf(f), adoptedWhen(f));
        },
        async then() {
          const f = await adopt(id);
          await mustHaveTeacher(id, f);
          mustConfirm(id, f, confirmed);
          return body.kind === 'answer' || body.kind === 'ask' ? say(id, body) : retry(id, f, pressed);
        },
      });
    },
  };
}
