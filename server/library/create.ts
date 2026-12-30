// 建立課程資料夾。
import fs from 'node:fs';
import path from 'node:path';
import { LESSON_MODES } from '../../shared/goals.ts';
import { isErrno, openDataRoot } from '../files/index.ts';
import { LessonError } from './errors.ts';
import { FILES } from './names.ts';
import { builtInTutor, preferredTutor, rootDir, savePreferences } from './preferences.ts';
import { FORMAT } from './store.ts';

/** 標題變成資料夾名稱：只留中文、英文字母與數字，其他換成一個「-」，最多 40 字，頭尾不留「-」。 */
export function slugify(title: string): string {
  const kept = Array.from(title, (ch) => (/^[\p{Script=Han}A-Za-z0-9]$/u.test(ch) ? ch : '-')).join('').replace(/-+/g, '-');
  return Array.from(kept).slice(0, 40).join('').replace(/^-+|-+$/g, '') || 'lesson';
}

function localDate(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** 開一個還沒有人用的資料夾：同名的在後面加編號。 */
function newFolder(base: string): { id: string; dir: string } {
  const lessonsDir = path.join(rootDir(), 'lessons');
  fs.mkdirSync(lessonsDir, { recursive: true });
  for (let n = 1; ; n++) {
    const id = n === 1 ? base : `${base}-${n}`;
    const dir = path.join(lessonsDir, id);
    try {
      fs.mkdirSync(dir);
      return { id, dir };
    } catch (e) {
      if (!isErrno(e, 'EEXIST')) throw e;
    }
  }
}

function materialPlace(source: string, cwd: string): string {
  if (/^https?:\/\//.test(source)) return source;
  const abs = path.resolve(cwd, source);
  if (!fs.existsSync(abs)) throw new LessonError(`教材路徑不存在：${source}`);
  return abs;
}

export interface NewLesson {
  title?: string;
  mode?: string;
  input?: string | null;
  /** 終端機開課時給的教材：網址，或檔案的位置。 */
  sources?: string[];
  tone?: string | null;
  /** 呼叫端確認過的編號；沒給就用上次選的內建老師。 */
  tutor?: string | null;
  detail?: string | null;
  language?: string | null;
}

/** `new`：建立資料夾、寫 lesson.json 與第一筆事件。cursor 是那筆事件的編號。 */
export function createLesson(o: NewLesson, cwd = process.cwd()): { dir: string; cursor: number } {
  const { title, mode = 'topic', input = null, sources = [], tone = null, tutor = null, detail = null, language = null } = o;
  if (typeof title !== 'string' || !title.trim()) throw new LessonError('缺少 --title');
  if (!LESSON_MODES.some((m) => m === mode)) throw new LessonError(`--mode 只能是 ${LESSON_MODES.join('、')}`);
  const places = sources.map((s) => materialPlace(s, cwd));
  openDataRoot(rootDir());
  const { id, dir } = newFolder(`${localDate()}-${slugify(title)}`);
  if (tutor !== null) savePreferences({ tutor });
  const createdAt = new Date().toISOString();
  const lesson = {
    id, title, mode, input, sources: places, tone, tutor: tutor ?? builtInTutor(preferredTutor()),
    ...(detail === null ? {} : { detail }), ...(language === null ? {} : { language }), createdAt, format: FORMAT,
  };
  fs.writeFileSync(path.join(dir, FILES.lesson), JSON.stringify(lesson, null, 2) + '\n');
  fs.writeFileSync(path.join(dir, FILES.events), JSON.stringify({ seq: 1, timestamp: createdAt, turn: 0, name: 'session_started' }) + '\n');
  return { dir, cursor: 1 };
}
