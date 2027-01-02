// 讀出一整堂課：目前的內容、上到哪裡，以及列表上的摘要。
import fs from 'node:fs';
import path from 'node:path';
import { hasEnded, latestTurn } from '../../shared/board/history.ts';
import type { Language, LessonStatus, LessonSummary } from '../../shared/lesson.ts';
import { DEFAULT_TUTOR, lessonLanguage } from '../../shared/rules.ts';
import { savedDeletion, type SavedHead } from '../../shared/schemas/lesson.ts';
import type { BoardCommand, LessonEvent } from '../../shared/schemas/records.ts';
import { readSaved } from '../files/index.ts';
import { answeredUpTo, caughtUp, owesTurn } from './catch-up.ts';
import { readHome, type HomeRecord } from './home-record.ts';
import { FILES } from './names.ts';
import { readBlueprint, readCommands, readEvents, readLessonHead } from './store.ts';
import { terminalServer, type TerminalServer } from './terminal.ts';

/** 終端機剛開課、白板 server 還沒開的這段時間，網頁不能動。 */
const TERMINAL_PREPARING_MS = 10 * 60_000;
/** 上課時間：相鄰事件的間隔加總，每段最多算這麼久。 */
const GAP_MAX_MS = 5 * 60_000;

/** 課程資料；id 是資料夾名稱，舊課沒記老師時 tutor 是預設的老師。 */
export type LessonHead = SavedHead & { id: string; language: Language; tutor: string };

/** 一堂課目前的全部內容。 */
export interface LessonFiles {
  dir: string;
  head: LessonHead;
  home: HomeRecord | null;
  events: LessonEvent[];
  commands: BoardCommand[];
  blueprint: string | null;
  terminal: TerminalServer | null;
  status: LessonStatus;
  /** 停著，但老師還欠一回合：終端機那邊問了沒回答，或回合只寫了前段。 */
  owesTurn: boolean;
}

function minutesOf(events: LessonEvent[]): number {
  const times = events.map((e) => Date.parse(e.timestamp));
  const ms = times.slice(1).reduce((sum, at, i) => sum + Math.min(GAP_MAX_MS, Math.max(0, at - times[i])), 0);
  return Math.round(ms / 60_000);
}

function statusOf({ head, home, events, commands, terminal }: Omit<LessonFiles, 'status' | 'owesTurn'>): LessonStatus {
  if (terminal) return 'terminal';
  const ended = hasEnded(events);
  if (home) return home.phase === 'ready' && ended ? 'done' : home.phase;
  if (ended) return 'done';
  if (commands.length) return 'ready';
  return Date.now() - Date.parse(head.createdAt) < TERMINAL_PREPARING_MS ? 'terminal_preparing' : 'not_ready';
}

/** 停在哪：最後的選項；學習者已經回應的話，是他最後說的。 */
function lastWords(events: LessonEvent[], commands: BoardCommand[]): string {
  const said = events.findLast((e) => e.name === 'learner_said');
  const turn = commands.at(-1)?.turn ?? 0;
  const offer = commands.findLast((c) => c.do === 'ask' && c.turn === turn);
  if (offer && !(said && said.turn >= turn)) return Array.isArray(offer.options) ? offer.options.join('／') : '';
  return said?.text ?? '';
}

/** 任何一個檔讀不懂就丟錯，整堂課算讀不出來。 */
export function readLesson(dir: string): LessonFiles {
  const saved = readLessonHead(dir);
  const home = readHome(dir);
  const events = readEvents(dir);
  const commands = readCommands(dir);
  const files = {
    dir, head: { ...saved, id: path.basename(dir), language: lessonLanguage(saved), tutor: saved.tutor ?? DEFAULT_TUTOR },
    home: home && caughtUp(home, events, commands),
    events, commands, terminal: terminalServer(dir), blueprint: readBlueprint(dir),
  };
  const status = statusOf(files);
  const handled = files.home?.handledSeq ?? answeredUpTo(events, commands);
  return { ...files, status, owesTurn: status === 'ready' && owesTurn(handled, events, commands) };
}

/** 上完的課下載時會照現在的內容做一份；網頁這邊做失敗過的除外。 */
export const hasReview = (f: LessonFiles): boolean =>
  f.home?.hasReview || (f.status === 'done' && f.home?.error?.code !== 'review_failed');

/** 什麼時候刪的；不在最近刪除裡時 null。 */
export const deletedAtOf = (dir: string): string | null =>
  readSaved(path.join(dir, FILES.deleted), (text) => savedDeletion.parse(JSON.parse(text)));

/** 列表用的檔案有沒有變：時間與大小。 */
const STAMPED = [FILES.lesson, FILES.home, FILES.events, FILES.commands, FILES.server, FILES.review, FILES.deleted];
export const stampOf = (dir: string): string => STAMPED.map((f) => {
  const s = fs.statSync(path.join(dir, f), { throwIfNoEntry: false });
  return s ? `${s.mtimeMs}:${s.size}` : '-';
}).join('|');

export function summarize(dir: string): LessonSummary {
  const f = readLesson(dir);
  const { id, title, mode, tutor, createdAt } = f.head;
  return {
    id, title, mode, tutor, status: f.status, queued: f.home?.queued ?? false, createdAt,
    updatedAt: f.events.at(-1)?.timestamp ?? createdAt, minutes: minutesOf(f.events), turns: latestTurn(f.commands),
    last: lastWords(f.events, f.commands), hasReview: hasReview(f),
    terminalUrl: f.terminal ? `http://localhost:${f.terminal.port}/` : null,
    deletedAt: deletedAtOf(dir),
  };
}
