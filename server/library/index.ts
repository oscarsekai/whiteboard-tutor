// 課程庫：建立、列出、搜尋、改名、刪除、復原，以及讀寫一堂課。課程資料夾只有這裡能碰。
import fs from 'node:fs';
import path from 'node:path';
import type { Language, LessonList, LessonSummary, LessonTeacher, Material } from '../../shared/lesson.ts';
import { titleMatches } from '../../shared/search.ts';
import { inTerminal } from '../../shared/status.ts';
import { writeFileAtomic } from '../files/index.ts';
import { withLock } from '../files/lock.ts';
import { answeredUpTo } from './catch-up.ts';
import { createLesson } from './create.ts';
import { InTerminal, LessonError } from './errors.ts';
import { newHome, writeHome, type HomeRecord } from './home-record.ts';
import { deletedAtOf, hasReview, readLesson, stampOf, summarize, type LessonFiles } from './lesson.ts';
import { FILES } from './names.ts';
import { writerFor, type LessonWriter } from './store.ts';
import { servedByOther, type TerminalServer } from './terminal.ts';
import { openTutors } from './tutors.ts';
import { asLessonError } from './writes.ts';

export type { HomeRecord } from './home-record.ts';
export type { LessonFiles, LessonHead } from './lesson.ts';
export type { TerminalServer } from './terminal.ts';
export type { Tutors } from './tutors.ts';

export interface NewWebLesson {
  title: string;
  mode: string;
  detail: string | null;
  input: string | null;
  tutor: string | null;
  language: Language;
  teacher: LessonTeacher;
  materials: Material[];
  /** 開課還要做的事（搬教材）；途中失敗就把剛建立的課收掉，不留下不會動的課。 */
  ready(dir: string): void;
}

/** 這裡面的課程資料夾；連不到東西的連結不算。 */
const foldersIn = (base: string): string[] => (fs.existsSync(base) ? fs.readdirSync(base) : [])
  .filter((n) => !n.startsWith('.') && fs.statSync(path.join(base, n), { throwIfNoEntry: false })?.isDirectory());

/** 還沒有人用的位置：同名的在後面加編號。 */
function freeDir(base: string, id: string): string {
  fs.mkdirSync(base, { recursive: true });
  let dir = path.join(base, id);
  for (let n = 2; fs.existsSync(dir); n++) dir = path.join(base, `${id}-${n}`);
  return dir;
}

const notFound = () => new LessonError('找不到這堂課', { status: 404 });

export function openLibrary(root: string) {
  const lessonsDir = path.join(root, 'lessons');
  const trashDir = path.join(root, 'trash');
  /** 檔案沒變就沿用上次算好的摘要。 */
  const cache = new Map<string, { stamp: string; summary: LessonSummary }>();
  /** 清單一直在重讀，同一堂課同樣的原因只寫一次。 */
  const reported = new Map<string, string>();

  const at = (base: string, id: string): string => {
    const dir = path.join(base, id);
    if (!id || id.startsWith('.') || path.dirname(dir) !== base || !fs.existsSync(path.join(dir, FILES.lesson))) throw notFound();
    return dir;
  };
  /** 最近刪除裡的一堂。資料夾名稱會重複使用，所以要連刪除時間一起對：不然列著舊清單的分頁會動到另一堂同名的課。 */
  const deletedDir = (id: string, deletedAt: string): string => {
    const dir = at(trashDir, id);
    if (deletedAtOf(dir) !== deletedAt) throw notFound();
    return dir;
  };
  const dirOf = (id: string): string => at(lessonsDir, id);

  const summaryAt = (dir: string): LessonSummary => {
    const stamp = stampOf(dir);
    const old = cache.get(dir);
    // 跟時間或別的程序有關的狀態不能沿用
    const fixed = !old?.summary.status.startsWith('terminal') && !fs.existsSync(path.join(dir, FILES.server));
    if (old?.stamp === stamp && fixed) return old.summary;
    const summary = summarize(dir);
    cache.set(dir, { stamp, summary });
    return summary;
  };
  const report = (name: string, e: unknown): void => {
    const reason = e instanceof Error ? e.message : String(e);
    if (reported.get(name) !== reason) process.stderr.write(`讀不出這堂課（${name}）：${reason}\n`);
    reported.set(name, reason);
  };

  const tutors = openTutors(root);
  return {
    /** 學習者自己做的老師。 */
    tutors,
    dirOf,
    summary: (id: string): LessonSummary => summaryAt(dirOf(id)),
    read: (id: string): LessonFiles => readLesson(dirOf(id)),
    ids: (): string[] => foldersIn(lessonsDir),
    /** 新的在前面；讀不出來的只回報有幾堂，其他課照常列出。 */
    list({ query = '', trash = false } = {}): LessonList {
      const base = trash ? trashDir : lessonsDir;
      const lessons: LessonSummary[] = [];
      let unreadable = 0;
      for (const name of foldersIn(base)) {
        try {
          lessons.push(summaryAt(path.join(base, name)));
        } catch (e) {
          unreadable += 1;
          report(name, e);
        }
      }
      const when = (l: LessonSummary): string => l.deletedAt ?? l.updatedAt;
      return { unreadable, lessons: lessons.filter((l) => titleMatches(l.title, query)).sort((a, b) => when(b).localeCompare(when(a))) };
    },
    create({ title, mode, detail, input, tutor, language, teacher, materials, ready }: NewWebLesson): string {
      const { dir } = createLesson({ title, mode, detail, input, tutor: tutors.forNewLesson(tutor), language });
      try {
        writeHome(dir, newHome({ phase: 'preparing', queued: true, teacher, materials, idleAt: 0, writerPid: process.pid }));
        ready(dir);
      } catch (e) {
        fs.rmSync(dir, { recursive: true, force: true });
        throw e;
      }
      return path.basename(dir);
    },
    /**
     * 網頁寫入：拿到寫入鎖之後再查一次終端機是不是正在上課，是的話丟 InTerminal，什麼都不寫。
     * act 收到的 now 是在鎖裡讀的整堂課；檢查和寫入一次做完，兩個分頁同時送只有一個會成功。
     * takingOver：接手時給，是要停掉的那個白板 server。還是它、或它已經關了就照做；等鎖時換成另一個（還在準備網頁也算）一樣丟 InTerminal。
     */
    async write<T>(id: string, act: (w: LessonWriter, now: LessonFiles) => T, takingOver?: TerminalServer | null): Promise<T> {
      const dir = dirOf(id);
      try {
        return await withLock(dir, () => {
          const now = readLesson(dir);
          if (takingOver) {
            if (servedByOther(dir, takingOver.pid)) throw new InTerminal('terminal');
          } else if (inTerminal(now.status)) throw new InTerminal(now.status);
          return act(writerFor(dir), now);
        });
      } catch (e) {
        throw asLessonError(e);
      }
    },
    /** 改 home.json；第一次從網頁動一堂沒有紀錄的課時，照目前的狀態建立。 */
    update(id: string, change: (home: HomeRecord) => Partial<HomeRecord>): HomeRecord {
      const f = readLesson(dirOf(id));
      const phase = inTerminal(f.status) ? (f.commands.length ? 'ready' : 'not_ready') : f.status;
      const handledSeq = answeredUpTo(f.events, f.commands);
      const home = f.home ?? newHome({ phase, seen: f.commands.length, handledSeq, hasReview: hasReview(f) });
      const next = { ...home, ...change(home) };
      if (next.queued && !home.queued) next.idleAt = f.commands.length; // 開始排隊
      writeHome(f.dir, next);
      return next;
    },
    /** 移到最近刪除；正在寫的要先停掉。 */
    trash(id: string): void {
      const dir = dirOf(id);
      writeFileAtomic(path.join(dir, FILES.deleted), JSON.stringify({ at: new Date().toISOString() }));
      fs.renameSync(dir, freeDir(trashDir, id));
      cache.delete(dir);
    },
    /** 從最近刪除移回，回傳課程 id：原本的名稱已經被別堂課用掉時會不一樣。 */
    restore(id: string, deletedAt: string): string {
      const dir = deletedDir(id, deletedAt);
      const back = freeDir(lessonsDir, id);
      fs.renameSync(dir, back);
      fs.rmSync(path.join(back, FILES.deleted), { force: true });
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
