// 終端機那邊寫課時不會動 home.json：從課堂紀錄看它上到哪裡，把網頁這邊的狀態對齊。
import type { BoardCommand, LessonEvent } from '../../shared/schemas/records.ts';
import type { HomeRecord } from './home-record.ts';
import { hasEnded, latestTurn, openTurn } from '../../shared/board/history.ts';

export const isQuestion = (e: LessonEvent): boolean => e.name === 'learner_said';
/** 學習者在這一回合回應過了沒：選了選項、寫了答案、發問都算。 */
export const respondedIn = (events: LessonEvent[], turn: unknown): boolean => events.some((e) => isQuestion(e) && e.turn === turn);

/** 老師停著的時候，已經回應到第幾個事件：最新回合之前的都由後面的回合回應過了；只寫了前段的回合還不算回應。 */
export function answeredUpTo(events: LessonEvent[], commands: BoardCommand[]): number {
  const next = openTurn(commands) ? latestTurn(commands) - 1 : latestTurn(commands);
  return events.findLast((e) => e.turn < next)?.seq ?? 0;
}

/** 老師欠學習者一回合：問了還沒回答，或回合只寫了前段。只有終端機的課停在半路時才會這樣。 */
export const owesTurn = (handledSeq: number, events: LessonEvent[], commands: BoardCommand[]): boolean =>
  commands.length > 0 && (openTurn(commands) > 0 || events.some((e) => isQuestion(e) && e.seq > handledSeq));

/** 補上終端機那邊的進度。網頁的老師正在寫時終端機寫不進去，不用對。 */
export function caughtUp(home: HomeRecord, events: LessonEvent[], commands: BoardCommand[]): HomeRecord {
  const now = continued(home, events, commands);
  // 網頁下課會進收尾；停著卻已經下課的，是在終端機下課的
  if ((now.phase !== 'ready' && now.phase !== 'interrupted') || !commands.length || !hasEnded(events)) return now;
  const summarized = commands.some((c) => c.closing && c.turn === latestTurn(commands));
  return { ...now, phase: 'done', turn: null, closeFailed: !summarized, error: summarized ? null : { code: 'no_summary', detail: '' } };
}

function continued(home: HomeRecord, events: LessonEvent[], commands: BoardCommand[]): HomeRecord {
  const answered = Math.max(home.handledSeq, answeredUpTo(events, commands));
  if (home.phase === 'ready' || home.phase === 'done') return { ...home, handledSeq: answered };
  const stopped = home.phase === 'interrupted' || home.phase === 'not_ready';
  if (!stopped && !home.queued) return home;
  const latest = latestTurn(commands);
  const { turn } = home;
  // 停著或排隊時多出來的，或比網頁寫的還後面的回合，都是終端機寫的；停在備課的課，網頁一條都還沒寫
  const known = turn?.index ?? (home.phase === 'not_ready' ? 0 : Infinity);
  if (latest <= known && (home.idleAt === null || commands.length <= home.idleAt)) return home;
  const resumed: HomeRecord = { ...home, phase: 'ready', queued: false, turn: null, error: null, writerPid: null };
  if (!turn || latest !== turn.index) return { ...resumed, handledSeq: answered };
  // 停下來的那一回合：寫完了才算。寫的時候又問的還沒回答，留給重試接著回答
  if (openTurn(commands) || events.some((e) => isQuestion(e) && e.seq > turn.upTo)) return home;
  return { ...resumed, handledSeq: Math.max(home.handledSeq, turn.upTo) };
}
