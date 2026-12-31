import type { AssetEntry, BoardCommand, LessonView, Update } from '@shared/lesson.ts';
import { inTerminal } from '@shared/status.ts';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useReducer } from 'react';
import { errorCode } from '@/api/client.ts';
import { assetUrl, getLesson, openLessonStream, reviewUrl } from '@/features/classroom/api/index.ts';
import { useText } from '@/shared/language/index.ts';
import { lookup, type Text } from '@/shared/text/index.ts';

/** 打開時老師已經寫完：先停在上次看到的地方，等學習者按「繼續上課」。中斷、收尾沒寫成不算寫完，直接看得到原因與重試。 */
const isWritten = ({ status, closeFailed }: LessonView): boolean => status === 'ready' || (status === 'done' && !closeFailed);

const queuedText = ({ waitingFor }: LessonView, t: Text['lesson']): string =>
  waitingFor.length ? t.queuedBehind(waitingFor.map((l) => l.title)) : t.queued;

/** 白板上一張插圖要顯示什麼；src 只有畫好時才有。 */
export interface AssetView { status: AssetEntry['status']; src: string | null }
/** 打開時的樣子；從終端機回到網頁時重新算一次。 */
export interface Opened { startAt: number; parked: boolean }
interface State {
  /** 第一次收到狀態之前是 null；之前補送的指令都先收著，一次給畫面。 */
  lesson: LessonView | null;
  opened: Opened | null;
  commands: BoardCommand[];
  assets: Record<string, AssetEntry>;
  connection: 'open' | 'lost' | 'refused';
}
type Action = { type: 'connection'; connection: State['connection'] } | { type: 'updates'; updates: Update[] };

const EMPTY: State = { lesson: null, opened: null, commands: [], assets: {}, connection: 'open' };

function reduce(state: State, action: Action): State {
  if (action.type === 'connection') return { ...state, connection: action.connection };
  const next = { ...state, commands: [...state.commands], assets: { ...state.assets } };
  for (const u of action.updates) {
    // 重連時補送的可能跟已經收到的重疊
    if (u.type === 'command' && u.index === next.commands.length + 1) next.commands.push(u.command);
    if (u.type === 'asset') next.assets[u.key] = u.entry;
    if (u.type === 'gone') next.connection = 'refused';
    if (u.type === 'state') {
      next.lesson = u.lesson;
      if (inTerminal(u.lesson.status)) {
        next.opened = null;
        continue;
      }
      const startAt = Math.min(u.lesson.seen, next.commands.length);
      // 上完而且全部看過的課沒有東西要接著播
      const nothingLeft = u.lesson.status === 'done' && startAt === next.commands.length;
      next.opened ??= { startAt, parked: next.commands.length > 0 && isWritten(u.lesson) && !nothingLeft };
    }
  }
  return next;
}

/**
 * 一堂課目前的內容，跟著 server 的推送更新。
 * - loading：lesson 是 null、problem 是 null。
 * - 錯誤：problem 是打不開的原因；只是斷線時 lost 為 true，內容留著、瀏覽器自己重連。
 * - 空資料：commands 是空陣列，代表老師還沒寫出第一條。
 * inTerminal：課在終端機那邊，不能從這裡上；這時 opened 是 null。
 * queuedText：排隊中要說的話，寫出正在寫的是哪幾堂；沒在排隊時 null。
 * reviewHref：下載複習包的網址；沒上完過的課是 null。再繼續上之後，到重新收尾前都是上一次的。
 * webCheck：查證標示與查過的網址；沒有這筆紀錄的課是 null。
 * 副作用：開著一條推送連線，卸下時關掉。
 */
export function useLesson(id: string) {
  const { lesson: t } = useText();
  const [state, dispatch] = useReducer(reduce, EMPTY);
  useEffect(() => {
    let early: Update[] | null = [];
    return openLessonStream(id, {
      onConnection: (connection) => dispatch({ type: 'connection', connection }),
      onMessage(u) {
        if (!early) return dispatch({ type: 'updates', updates: [u] });
        early.push(u);
        if (u.type !== 'state') return;
        dispatch({ type: 'updates', updates: early });
        early = null;
      },
    });
  }, [id]);
  const assets = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(state.assets).map(([key, a]): [string, AssetView] => [
          key,
          { status: a.status, src: a.status === 'ready' && a.file ? assetUrl(id, a.file) : null },
        ]),
      ),
    [id, state.assets],
  );
  // 狀態一直在推，內容沒變就沿用同一個物件，展開的來源清單才不會收起來
  const { verified = null, webSources = [] } = state.lesson ?? {};
  const listed = webSources.join('\n');
  const webCheck = useMemo(() => verified && { status: verified, sources: listed ? listed.split('\n') : [] }, [verified, listed]);
  const refused = state.connection === 'refused';
  // 推送連線被拒時瀏覽器不說原因，另外問一次
  const reason = useQuery({ queryKey: ['lesson', id], queryFn: () => getLesson(id), enabled: refused, retry: false });
  return {
    lesson: state.lesson,
    inTerminal: state.lesson !== null && inTerminal(state.lesson.status),
    opened: state.opened,
    commands: state.commands,
    assets,
    lost: state.connection === 'lost',
    queuedText: state.lesson?.queued ? queuedText(state.lesson, t) : null,
    reviewHref: state.lesson?.hasReview ? reviewUrl(id) : null,
    webCheck, problem: refused && !reason.isFetching ? lookup(t.problem, errorCode(reason.error)) ?? t.problemDefault : null,
  };
}
