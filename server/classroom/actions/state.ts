// 課程狀態怎麼變：開始新的一回合、停下來、收尾、上完。每一步先存檔再通知網頁。
import type { HomeRecord, Library } from '../../library/index.ts';
import type { Reviews } from '../../review/review.ts';
import type { LessonStatus } from '../../../shared/lesson.ts';
import type { Push } from '../push.ts';
import { withoutAnswer } from '../without-answer.ts';

export const fail = (code: string, detail = ''): NonNullable<HomeRecord['error']> => ({ code, detail });

/** 寫到一半停下來之後的狀態。 */
export const STOPPED = { preparing: 'not_ready', writing: 'interrupted', closing: 'done' } as const satisfies
  Partial<Record<LessonStatus, LessonStatus>>;

/** 排一個新的回合。 */
export const newTurn = (): Partial<HomeRecord> =>
  ({ phase: 'writing', queued: true, turn: null, error: null, reopened: false, writerPid: process.pid });

interface StateParts { library: Library; push: Pick<Push, 'changed'>; reviews: Reviews }

export function openState({ library, push, reviews }: StateParts) {
  function save(id: string, change: Partial<HomeRecord> | ((h: HomeRecord) => Partial<HomeRecord>)): HomeRecord {
    const home = library.update(id, typeof change === 'function' ? change : () => change);
    push.changed(id);
    return home;
  }
  /** 做一份複習包；做不成時記下原因並回傳 false，上課照常。 */
  function tryReview(id: string): boolean {
    try {
      reviews.save(library.dirOf(id));
      return true;
    } catch (e) {
      process.stderr.write(`複習包沒有做成（${id}）：${e instanceof Error ? e.stack : e}\n`);
      return false;
    }
  }
  /** 收尾寫好了，或做不到（給 error）：課程都算上完，也都有複習包。 */
  function finishLesson(id: string, handledSeq: number, error: HomeRecord['error'] = null): void {
    const exported = tryReview(id);
    const why = error ?? (exported ? null : fail('review_failed'));
    save(id, (h) => ({
      phase: 'done', turn: why ? h.turn : null, handledSeq, writerPid: null, queued: false, closeFailed: why !== null, error: why,
      reopened: false, hasReview: exported || h.hasReview,
    }));
  }
  /** 中斷或失敗之後的狀態：備課是沒準備好、回合是中斷、收尾是上完了。 */
  function settle(id: string, code: string, detail = ''): void {
    const f = library.read(id);
    const { home, commands } = f;
    const error = withoutAnswer(fail(code, detail), f);
    if (home?.phase === 'closing') return finishLesson(id, home.handledSeq, error);
    if (home?.phase !== 'preparing' && home?.phase !== 'writing') return;
    save(id, { phase: STOPPED[home.phase], queued: false, writerPid: null, idleAt: home.idleAt ?? commands.length, error });
  }
  /** 打開課程頁：上次按了「再繼續上」沒發問就離開的，是上完了。 */
  function opened(id: string): void {
    if (library.read(id).home?.reopened) save(id, { reopened: false });
  }
  return { save, tryReview, finishLesson, settle, opened };
}
export type State = ReturnType<typeof openState>;
