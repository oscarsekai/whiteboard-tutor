// 給網頁看的課程狀態。
import { isQuestion } from '../library/catch-up.ts';
import type { Library, LessonFiles } from '../library/index.ts';
import { chosenOptions, writtenAnswers } from '../review/review.ts';
import type { Teachers } from '../teacher/index.ts';
import type { LessonStatus, LessonView, SourceTrouble } from '../../shared/lesson.ts';
import type { Queue } from './queue.ts';
import type { Run } from './run/index.ts';
import { withoutAnswer } from './without-answer.ts';

/** 寫到一半停下來之後的狀態。 */
const STOPPED: Partial<Record<LessonStatus, LessonStatus>> = { preparing: 'not_ready', writing: 'interrupted', closing: 'done' };

/** 存檔裡沒有、只有這次啟動才知道的。 */
export interface Live {
  queue: Pick<Queue, 'running' | 'isRunning' | 'since'>;
  /** 正在寫的進度；沒在寫時沒有。 */
  progress(id: string): Run['progress'] | undefined;
  /** 老師停下來了，但狀態存不進檔案。 */
  unsaved(id: string): boolean;
}

export function openSnapshot({ library, teachers, live }: { library: Library; teachers: Teachers; live: Live }) {
  /** 排隊時在等哪幾堂。 */
  const waitingFor = (id: string): { id: string; title: string }[] => live.queue.running().filter((x) => x !== id).flatMap((x) => {
    try {
      return [{ id: x, title: library.summary(x).title }];
    } catch {
      return [];
    }
  });
  function progressOf(id: string): LessonView['progress'] {
    const now = live.progress(id);
    const start = live.queue.since(id) ?? now?.startedAt;
    if (!start) return null;
    const { step = 'check', stalled = false, checking = false } = now ?? {};
    return { step, startedAt: new Date(start).toISOString(), stalled, checking };
  }
  function teacherOf(home: LessonFiles['home']): LessonView['teacher'] {
    if (!home?.teacher) return null;
    const { canSearch, images } = teachers.abilities(home.teacher);
    return { ...home.teacher, ...teachers.label(home.teacher), canSearch, images };
  }

  return (id: string, teacherProblem: SourceTrouble | null): LessonView => {
    const f = library.read(id);
    const { turns, hasReview, terminalUrl } = library.summary(id);
    const lost = live.unsaved(id) && f.home;
    const h = lost ? { ...lost, queued: false, closeFailed: lost.phase === 'closing', error: { code: 'crashed', detail: '' } } : f.home;
    const status = lost ? STOPPED[f.status] ?? f.status : f.status;
    const queued = h?.queued ?? false;
    const answering = h?.turn && !queued ? h.turn.upTo : h?.handledSeq ?? 0;
    return {
      id, title: f.head.title, mode: f.head.mode, tutor: f.head.tutor, language: f.head.language, status, queued,
      waitingFor: queued ? waitingFor(id) : [],
      teacher: teacherOf(h), teacherProblem,
      verified: h?.verified ?? null, webSources: h?.webSources ?? [],
      seen: h?.seen ?? f.commands.length, total: f.commands.length, turns,
      answered: f.events.some((e) => isQuestion(e) && e.turn === turns),
      error: withoutAnswer(h?.error ?? null, f), // 存的時候擋過了；下課後才存、又再繼續上的，要在這裡擋
      progress: progressOf(id),
      closeFailed: h?.closeFailed ?? false, hasReview, reopened: h?.reopened ?? false, takenOver: h?.takenOver ?? false,
      hasBlueprint: f.blueprint !== null, terminalUrl, materials: h?.materials ?? [],
      pendingQuestions: h && status === 'writing' ? f.events.filter((e) => isQuestion(e) && e.seq > answering).length : 0,
      owesTurn: f.owesTurn, chosen: chosenOptions(f.events), wrote: writtenAnswers(f.events),
    };
  };
}
