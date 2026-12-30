// 課程庫：建立、列出、搜尋、改名、刪除、復原，以及讀寫一堂課的檔案。
import fs from 'node:fs';
import path from 'node:path';
import type { BoardCommand, Language, LessonList, LessonStatus, LessonSummary, LessonTeacher, Material } from '../../shared/lesson.ts';
import type { LessonEvent } from '../teacher/index.ts';
import { answeredUpTo, caughtUp, owesTurn } from './catch-up.ts';
import { hasEnded, latestTurn } from '../../shared/board/history.ts';
import { titleMatches } from '../../shared/search.ts';
import { BrokenFile, readSaved } from '../files/index.ts';
import { lessonLanguage } from '../../shared/rules.ts';
import { inTerminal } from '../../shared/status.ts';
import { newHome, readHome, writeHome, type HomeRecord } from './home-record.ts';
import { createLesson, FILES, LessonError, readBlueprint, readCommands, readEvents, readLessonHead, withLock, writeFileAtomic } from './store.mjs';
import { openTutors } from './tutors.ts';
import { terminalServer, type TerminalServer } from './terminal.ts';

export type { HomeRecord } from './home-record.ts';
export type { TerminalServer } from './terminal.ts';
export type { Tutors } from './tutors.ts';

/** 終端機剛開課、白板 server 還沒開的這段時間，網頁不能動。 */
const TERMINAL_PREPARING_MS = 10 * 60_000;
/** 上課時間：相鄰事件的間隔加總，每段最多算這麼久。 */
const GAP_MAX_MS = 5 * 60_000;

export interface LessonHead { id: string; title: string; mode: string; input: string | null; tutor: string; tone: string | null; createdAt: string;
  /** 開課時補充問題的答案；沒選、終端機開的課沒有。 */
  detail?: string;
  /** 開課時的語言，之後不變；存檔裡沒有的是中文。 */
  language: Language }

/** 一堂課目前的全部內容。 */
export interface LessonFiles { dir: string; head: LessonHead; home: HomeRecord | null; events: LessonEvent[]; commands: BoardCommand[]; blueprint: string | null; terminal: TerminalServer | null; status: LessonStatus;
  /** 停著，但老師還欠一回合：終端機那邊問了沒回答，或回合只寫了前段。 */
  owesTurn: boolean }

const DELETED = 'deleted.json';

function minutesOf(events: LessonEvent[]): number {
  let ms = 0;
  for (let i = 1; i < events.length; i++) ms += Math.min(GAP_MAX_MS, Math.max(0, Date.parse(events[i].timestamp) - Date.parse(events[i - 1].timestamp)));
  return Math.round(ms / 60_000);
}

function statusOf(head: LessonHead, home: HomeRecord | null, events: LessonEvent[], commands: BoardCommand[], terminal: TerminalServer | null): LessonStatus {
  if (terminal) return 'terminal';
  const ended = hasEnded(events);
  if (home) return home.phase === 'ready' && ended ? 'done' : home.phase;
  if (ended) return 'done';
  if (commands.length) return 'ready';
  return Date.now() - Date.parse(head.createdAt) < TERMINAL_PREPARING_MS ? 'terminal_preparing' : 'not_ready';
}

function lastWords(events: LessonEvent[], commands: BoardCommand[]): string {
  const said = events.findLast((e) => e.name === 'learner_said');
  const turn = commands.at(-1)?.turn ?? 0;
  const offer = commands.findLast((c) => c.do === 'ask' && c.turn === turn);
  if (offer && !(said && said.turn >= turn)) return Array.isArray(offer.options) ? offer.options.join('／') : '';
  return typeof said?.text === 'string' ? said.text : '';
}

export function openLibrary(root: string) {
  const lessonsDir = path.join(root, 'lessons');
  const trashDir = path.join(root, 'trash');
  /** 檔案沒變就沿用上次算好的摘要。 */
  const cache = new Map<string, { stamp: string; summary: LessonSummary }>();

  /** 清單一直在重讀，同一堂課同樣的原因只寫一次。 */
  const reported = new Map<string, string>();

  const at = (base: string, id: string): string => {
    const dir = path.join(base, id);
    if (!id || id.startsWith('.') || path.dirname(dir) !== base || !fs.existsSync(path.join(dir, FILES.lesson))) throw new LessonError('找不到這堂課', { status: 404 });
    return dir;
  };
  const deletedAtOf = (dir: string): string | null => {
    const file = path.join(dir, DELETED);
    return readSaved(file, (text) => String(JSON.parse(text).at));
  };
  /** 最近刪除裡的一堂。資料夾名稱會重複使用，所以要連刪除時間一起對：不然列著舊清單的分頁會動到另一堂同名的課。 */
  const deletedDir = (id: string, deletedAt: string): string => {
    const dir = at(trashDir, id);
    if (deletedAtOf(dir) !== deletedAt) throw new LessonError('找不到這堂課', { status: 404 });
    return dir;
  };
  const dirOf = (id: string): string => at(lessonsDir, id);

  const readDir = (dir: string): LessonFiles => {
    const head: LessonHead = readLessonHead(dir);
    if (typeof head?.title !== 'string' || typeof head.createdAt !== 'string' || Number.isNaN(Date.parse(head.createdAt))) throw new BrokenFile(path.join(dir, FILES.lesson), '沒有課名或開課時間');
    const saved = readHome(dir);
    const events: LessonEvent[] = readEvents(dir);
    const commands: BoardCommand[] = readCommands(dir);
    const home = saved && caughtUp(saved, events, commands);
    const terminal = terminalServer(dir);
    const status = statusOf(head, home, events, commands, terminal);
    return { dir, head: { ...head, id: path.basename(dir), language: lessonLanguage(head) }, home, events, commands, blueprint: readBlueprint(dir), terminal, status, owesTurn: status === 'ready' && owesTurn(home?.handledSeq ?? answeredUpTo(events, commands), events, commands) };
  };
  /** 上完的課下載時會照現在的內容做一份；網頁這邊做失敗過的除外。 */
  const hasReview = (f: LessonFiles): boolean => f.home?.hasReview || (f.status === 'done' && f.home?.error?.code !== 'review_failed');
  const summarize = (dir: string): LessonSummary => {
    const stamp = [FILES.lesson, FILES.home, FILES.events, FILES.commands, FILES.server, FILES.review, DELETED].map((f) => {
      const s = fs.statSync(path.join(dir, f), { throwIfNoEntry: false });
      return s ? `${s.mtimeMs}:${s.size}` : '-';
    }).join('|');
    const old = cache.get(dir);
    // 跟時間或別的程序有關的狀態不能沿用
    if (old?.stamp === stamp && !old.summary.status.startsWith('terminal') && !fs.existsSync(path.join(dir, FILES.server))) return old.summary;
    const f = readDir(dir);
    const summary: LessonSummary = {
      id: f.head.id, title: f.head.title, mode: f.head.mode, tutor: f.head.tutor, status: f.status, queued: f.home?.queued ?? false, createdAt: f.head.createdAt,
      updatedAt: f.events.at(-1)?.timestamp ?? f.head.createdAt, minutes: minutesOf(f.events), turns: latestTurn(f.commands), last: lastWords(f.events, f.commands),
      hasReview: hasReview(f),
      terminalUrl: f.terminal ? `http://localhost:${f.terminal.port}/` : null,
      deletedAt: deletedAtOf(dir),
    };
    cache.set(dir, { stamp, summary });
    return summary;
  };
  /** 這裡面的課程資料夾；連不到東西的連結不算。 */
  const folders = (base: string): string[] => (fs.existsSync(base) ? fs.readdirSync(base).filter((n) => !n.startsWith('.') && fs.statSync(path.join(base, n), { throwIfNoEntry: false })?.isDirectory()) : []);
  const freeDir = (base: string, id: string): string => {
    fs.mkdirSync(base, { recursive: true });
    let dir = path.join(base, id);
    for (let n = 2; fs.existsSync(dir); n++) dir = path.join(base, `${id}-${n}`);
    return dir;
  };

  const tutors = openTutors(root);
  return {
    /** 學習者自己做的老師。 */
    tutors,
    dirOf,
    summary: (id: string): LessonSummary => summarize(dirOf(id)),
    read: (id: string): LessonFiles => readDir(dirOf(id)),
    ids: (): string[] => folders(lessonsDir),
    /** 新的在前面；讀不出來的只回報有幾堂。 */
    list({ query = '', trash = false } = {}): LessonList {
      const base = trash ? trashDir : lessonsDir;
      const lessons: LessonSummary[] = [];
      let unreadable = 0;
      for (const n of folders(base)) {
        try {
          lessons.push(summarize(path.join(base, n)));
        } catch (e) {
          unreadable += 1; // 這一堂壞了，其他課照常列出
          const reason = e instanceof Error ? e.message : String(e);
          if (reported.get(n) !== reason) process.stderr.write(`讀不出這堂課（${n}）：${reason}\n`);
          reported.set(n, reason);
        }
      }
      return { unreadable, lessons: lessons.filter((l) => titleMatches(l.title, query)).sort((a, b) => (b.deletedAt ?? b.updatedAt).localeCompare(a.deletedAt ?? a.updatedAt)) };
    },
    /** ready：開課還要做的事（搬教材）；途中失敗就把剛建立的課收掉，不留下不會動的課。 */
    create(o: { title: string; mode: string; detail: string | null; input: string | null; tutor: string | null; language: Language; teacher: LessonTeacher; materials: Material[]; ready(dir: string): void }): string {
      const { dir } = createLesson({ title: o.title, mode: o.mode, detail: o.detail, input: o.input, tutor: tutors.forNewLesson(o.tutor), language: o.language, sources: [], tone: null });
      try {
        writeHome(dir, newHome({ phase: 'preparing', queued: true, teacher: o.teacher, materials: o.materials, idleAt: 0, writerPid: process.pid }));
        o.ready(dir);
      } catch (e) {
        fs.rmSync(dir, { recursive: true, force: true });
        throw e;
      }
      return path.basename(dir);
    },
    /** 改 home.json；第一次從網頁動一堂沒有紀錄的課時，照目前的狀態建立。 */
    update(id: string, change: (home: HomeRecord) => Partial<HomeRecord>): HomeRecord {
      const f = readDir(dirOf(id));
      const phase = inTerminal(f.status) ? (f.commands.length ? 'ready' : 'not_ready') : f.status;
      const home = f.home ?? newHome({ phase, seen: f.commands.length, handledSeq: answeredUpTo(f.events, f.commands), hasReview: hasReview(f) });
      const next = { ...home, ...change(home) };
      if (next.queued && !home.queued) next.idleAt = f.commands.length; // 開始排隊
      writeHome(f.dir, next);
      return next;
    },
    async rename(id: string, title: string): Promise<void> {
      const dir = dirOf(id);
      await withLock(dir, () => writeFileAtomic(path.join(dir, FILES.lesson), `${JSON.stringify({ ...readLessonHead(dir), title }, null, 2)}\n`));
    },
    /** 移到最近刪除；正在寫的要先停掉。 */
    trash(id: string): void {
      const dir = dirOf(id);
      writeFileAtomic(path.join(dir, DELETED), JSON.stringify({ at: new Date().toISOString() }));
      fs.renameSync(dir, freeDir(trashDir, id));
      cache.delete(dir);
    },
    /** 從最近刪除移回，回傳課程 id：原本的名稱已經被別堂課用掉時會不一樣。 */
    restore(id: string, deletedAt: string): string {
      const dir = deletedDir(id, deletedAt);
      const back = freeDir(lessonsDir, id);
      fs.renameSync(dir, back);
      fs.rmSync(path.join(back, DELETED), { force: true });
      cache.delete(dir);
      return path.basename(back);
    },
    /** 把最近刪除裡的課永久刪除，救不回來。 */
    purge(id: string, deletedAt: string): void {
      const dir = deletedDir(id, deletedAt);
      fs.rmSync(dir, { recursive: true, force: true });
      cache.delete(dir);
    },
  };
}
export type Library = ReturnType<typeof openLibrary>;
