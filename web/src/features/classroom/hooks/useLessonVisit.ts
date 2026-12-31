import type { LearnerEvent, LessonView } from '@shared/lesson.ts';
import { useCallback, useRef, useState } from 'react';
import type { Opened } from './useLesson.ts';
import type { Sent } from './useLessonActions.ts';

/** 這些狀態老師停著，可以從頭重播。 */
const REPLAYABLE: LessonView['status'][] = ['ready', 'interrupted', 'done'];

interface Visit {
  latest: LessonView | null;
  opened: Opened | null;
  send(event: LearnerEvent): Promise<Sent>;
  saveSeen(count: number): Promise<void>;
}

/**
 * 這一次打開課程頁的進度：停著、接著上、從頭重播、再繼續上。
 * - loading：lesson 是 null，課程還沒讀到。
 * - 錯誤：problem 是繼續上課或再繼續上沒有送成的原因，可以再按一次；學習者自己不繼續的不算。
 * - 空資料：不適用。
 * lesson 的 reopened 只算這一次打開：離開再回來仍是上完了，要再按一次。startAt 是白板直接還原到第幾條。
 * 副作用：老師欠一回合時，resume 會請它寫；看到哪裡會記下來，重播時不記。onProgress 是穩定的參考，其他函式每次 render 都是新的。
 */
export function useLessonVisit({ latest, opened, send, saveSeen }: Visit) {
  /** 按過「繼續上課」的是哪一次打開；從終端機回來算重新打開。 */
  const [resumed, setResumed] = useState<Opened | null>(null);
  const [reopened, setReopened] = useState(false);
  const [replaying, setReplaying] = useState(false);
  const [problem, setProblem] = useState<Exclude<Sent, 'ok' | 'unconfirmed'> | null>(null);
  const reached = useRef(0);
  const [back, setBack] = useState(0); // 重播完從這裡接回來
  const act = async (event: LearnerEvent | null, then: () => void) => {
    const sent = event === null ? 'ok' : await send(event);
    setProblem(sent === 'ok' || sent === 'unconfirmed' ? null : sent);
    if (sent === 'ok') then();
  };
  return {
    lesson: latest && { ...latest, reopened: latest.reopened && reopened },
    parked: opened !== null && opened.parked && resumed !== opened, startAt: Math.max(opened?.startAt ?? 0, back),
    replaying, problem, canReplay: latest !== null && REPLAYABLE.includes(latest.status),
    resume: () => act(latest?.owesTurn ? { kind: 'retry' } : null, () => setResumed(opened)),
    reopen: () => act({ kind: 'reopen' }, () => setReopened(true)),
    replay: () => { setBack(reached.current); setReplaying(true); },
    endReplay: () => setReplaying(false),
    onProgress: useCallback((count: number) => {
      reached.current = Math.max(reached.current, count);
      void saveSeen(count);
    }, [saveSeen]),
  };
}
