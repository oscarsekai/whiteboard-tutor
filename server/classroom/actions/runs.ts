// 叫老師寫一步，並把結果存成課程狀態。
import { readApiKey } from '../image-key.ts';
import type { LessonFor } from '../lesson-for.ts';
import type { Push } from '../push.ts';
import type { Queue } from '../queue.ts';
import { startRun, type Outcome, type Run, type RunLesson } from '../run/index.ts';
import type { Times } from '../settings.ts';
import type { State } from './state.ts';
import { newTurn } from './state.ts';
import { isQuestion } from '../../library/catch-up.ts';
import { InTerminal } from '../../library/errors.ts';
import type { HomeRecord, Library } from '../../library/index.ts';
import { readEvents } from '../../library/store.ts';
import type { Teachers } from '../../teacher/index.ts';
import { latestTurn } from '../../../shared/board/history.ts';
import type { LessonTeacher } from '../../../shared/lesson.ts';

export const sameTeacher = (a: LessonTeacher | null, b: LessonTeacher | null): boolean =>
  a?.sourceId === b?.sourceId && a?.model === b?.model && a?.effort === b?.effort;

export interface RunsOptions {
  library: Library;
  teachers: Teachers;
  times: Times;
  queue: Pick<Queue, 'add'>;
  push: Pick<Push, 'changed' | 'command'>;
  state: State;
  lessonFor: LessonFor;
}

export function openRuns({ library, teachers, times, queue, push, state, lessonFor }: RunsOptions) {
  const { save, settle, finishLesson } = state;
  const runs = new Map<string, Run>();
  /** 老師停下來了，但狀態存不進檔案的課；重新開始寫就拿掉。 */
  const unsaved = new Set<string>();

  /** 執行途中讀寫這堂課的方式。started 是開始寫時的狀態。 */
  function storeOf(id: string, teacher: LessonTeacher, started: HomeRecord): RunLesson {
    const now = () => {
      const f = library.read(id);
      const home = f.home ?? started;
      return { home, lesson: lessonFor(f, { materials: home.materials, teacher }) };
    };
    return {
      now() {
        const { home: { materials, newUrls, webSources }, lesson } = now();
        return { lesson, materials, newUrls, webSources };
      },
      planned: ({ text, sources }, signal) => library.write(id, (w) => {
        if (signal.aborted) return;
        w.blueprint(text);
        save(id, { verified: sources.length ? 'verified' : 'none', webSources: sources });
      }),
      async revised(urls, plan, signal) {
        if (plan) {
          await library.write(id, (w) => { if (!signal.aborted) w.blueprint(plan.text); });
          if (signal.aborted) return;
          const verified = library.read(id).home?.verified;
          if (verified === 'verified' || verified === 'partial') {
            save(id, (h) => ({ webSources: plan.sources.length ? plan.sources : h.webSources }));
          }
        }
        save(id, (h) => ({ newUrls: h.newUrls.filter((u) => !urls.includes(u)) }));
      },
      openTurn(kind) {
        const { home, lesson } = now();
        const { events, commands } = lesson;
        // 排隊時才問的也算進這回合；重試時沿用上次要回應的事件
        const turn = home.turn?.kind === kind ? home.turn
          : { index: latestTurn(commands) + 1, kind, from: home.handledSeq, upTo: events.at(-1)?.seq ?? 0 };
        save(id, { turn });
        return { lesson, turn };
      },
      write: (act) => library.write(id, act),
      began: () => { save(id, { phase: 'writing' }); },
      wrote(command, index, canSearch) {
        if (!canSearch && library.read(id).home?.verified === 'verified') save(id, { verified: 'partial' });
        push.command(id, index, command);
      },
    };
  }

  function apply(id: string, outcome: Outcome, teacher: LessonTeacher, final: boolean): void {
    if (outcome.end === 'stopped') return; // 按停止的那一方會決定接下來的狀態
    if (outcome.end === 'failed') {
      // 途中換過老師的話，原因是原本那位的，跟現在這位無關
      if (sameTeacher(library.read(id).home?.teacher ?? null, teacher)) settle(id, outcome.code, outcome.detail);
      else settle(id, 'teacher_changed');
      return;
    }
    const { upTo } = outcome;
    if (final) return finishLesson(id, upTo);
    // 寫的時候收到的問題：跟「寫完」存在同一步，server 這時被關掉也接得回來
    const asked = readEvents(library.dirOf(id)).some((e) => isQuestion(e) && e.seq > upTo);
    save(id, { ...(asked ? newTurn() : { phase: 'ready', turn: null, writerPid: null }), handledSeq: upTo });
  }

  async function execute(id: string): Promise<void> {
    const home = save(id, { queued: false, idleAt: null, writerPid: process.pid, error: null });
    const { teacher, phase } = home;
    if (!teacher) return settle(id, 'start', '這堂課還沒有選老師');
    const release = teachers.hold(teacher);
    try {
      const run = startRun({
        kind: phase === 'preparing' ? 'prepare' : phase === 'closing' ? 'final' : 'turn',
        teacher, ai: teachers, lesson: storeOf(id, teacher, home), times,
        hasImageKey: () => Boolean(readApiKey()), changed: () => push.changed(id),
      });
      runs.set(id, run);
      apply(id, await run.result, teacher, phase === 'closing');
    } finally {
      release();
    }
  }

  /** 排進去寫；已經在寫的，寫完會自己看要不要接著寫。 */
  const schedule = (id: string): void => {
    unsaved.delete(id);
    queue.add(id);
  };

  return {
    schedule,
    get: (id: string): Run | undefined => runs.get(id),
    unsaved: (id: string): boolean => unsaved.has(id),
    /** 有新的要回應：正在寫的那一回合寫完會自己接著寫。 */
    wake(id: string): void {
      if (!runs.has(id)) schedule(id);
    },
    /** 給排隊叫的：寫這堂課，出錯也不丟出去。 */
    async run(id: string): Promise<void> {
      try {
        await execute(id);
      } catch (e) {
        // 拿到寫入鎖才發現終端機在上課：什麼都沒寫，停下來就好
        const opened = e instanceof InTerminal;
        if (!opened) process.stderr.write(`上課流程出錯（${id}）：${(e instanceof Error && e.stack) || e}\n`);
        try {
          if (opened) settle(id, 'stopped');
          else settle(id, 'crashed', '程式出錯，請重試');
        } catch (err) {
          // 狀態檔壞了、資料夾不能寫：存不進去就先記在這裡，不能停在「正在寫」，也不能讓整個首頁停掉
          unsaved.add(id);
          process.stderr.write(`記不下停下來的原因（${id}）：${err instanceof Error ? err.message : err}\n`);
        }
      }
    },
    /** 給排隊叫的：寫完了；寫的時候又有人問就回傳 true，再排一次。 */
    ended(id: string): boolean {
      runs.delete(id);
      try {
        const { home } = library.read(id);
        const again = home?.phase === 'writing' && home.queued;
        if (again) unsaved.delete(id);
        return again ?? false;
      } catch (e) {
        process.stderr.write(`接續下一回合時出錯（${id}）：${e instanceof Error ? e.message : e}\n`);
        return false;
      }
    },
  };
}
export type Runs = ReturnType<typeof openRuns>;
