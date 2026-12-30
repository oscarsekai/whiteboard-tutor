// 白板課資料夾：路徑、讀檔、鎖、寫入事件與指令。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BrokenFile, openDataRoot, readSaved } from '../files/index.ts';
import { LESSON_MODES } from '../../shared/goals.ts';
import { DEFAULT_TUTOR, isBuiltInTutor, isLanguage, isOwnTutorId, TUTORS } from '../../shared/rules.mjs';

/** 給使用者看的錯誤：bin 印到 stderr、非 0 結束；server 轉成 HTTP 狀態碼。 */
export class LessonError extends Error {
  constructor(message, { status = 400 } = {}) {
    super(message);
    this.status = status;
  }
}

/** 格式不是這一版的課：不讀也不改。 */
export class UnsupportedLesson extends LessonError {
  constructor() {
    super('這堂課的格式不支援', { status: 409 });
  }
}

export const FILES = {
  lesson: 'lesson.json',
  blueprint: 'blueprint.md',
  events: 'events.jsonl',
  commands: 'commands.jsonl',
  lock: '.lock',
  server: 'server.json',
  review: 'review.html',
  assets: 'assets.json',
  assetsDir: 'assets',
  materialsDir: 'materials',
  home: 'home.json', // 從網頁上課的狀態；只在終端機上過的課沒有
};

export function rootDir() {
  return process.env.WHITEBOARD_TUTOR_HOME || path.join(os.homedir(), '.whiteboard-tutor');
}

/** 這一版寫的、也讀得懂的課程格式。 */
const FORMAT = 2;

export const nowIso = () => new Date().toISOString();

/** 標題變成資料夾名稱：只留中文、英文字母與數字，其他換成一個「-」，最多 40 字，頭尾不留「-」。 */
export function slugify(title) {
  let s = Array.from(title, (ch) => (/^[\p{Script=Han}A-Za-z0-9]$/u.test(ch) ? ch : '-')).join('');
  s = s.replace(/-+/g, '-');
  s = Array.from(s).slice(0, 40).join('');
  s = s.replace(/^-+|-+$/g, '');
  return s || 'lesson';
}

function localDate(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// ---- 上次選的老師與介面語言：記在根目錄 ----
const preferencesFile = () => path.join(rootDir(), 'preferences.json');

function readPreferences() {
  try {
    return JSON.parse(fs.readFileSync(preferencesFile(), 'utf8')) ?? {};
  } catch {
    return {}; // 還沒選過，或檔案壞了
  }
}
/** 上次選的老師編號；自訂的還在不在由 tutors.ts 看。 */
export function preferredTutor() {
  const { tutor } = readPreferences();
  return isBuiltInTutor(tutor) || isOwnTutorId(tutor) ? tutor : DEFAULT_TUTOR;
}
/** 選過的介面語言；沒選過是 null，由網頁照瀏覽器的語言決定。 */
export function preferredLanguage() {
  const { language } = readPreferences();
  return isLanguage(language) ? language : null;
}
/**
 * 記下選的老師或介面語言，沒給的那一項不變。
 * @param {{tutor?: string, language?: string}} change
 */
export function savePreferences(change) {
  openDataRoot(rootDir());
  writeFileAtomic(preferencesFile(), JSON.stringify({ ...readPreferences(), ...change }) + '\n');
}
/** 終端機那邊只收內建的：在那裡上課的 agent 讀不到自訂老師的清單。 */
export function assertBuiltInTutor(tutor) {
  if (!isBuiltInTutor(tutor)) throw new LessonError(`老師只能是 ${TUTORS.map((t) => t.id).join('、')}，收到 ${JSON.stringify(tutor)}`, { status: 400 });
}

/** 終端機那邊由誰講：自訂的、不存在的編號都由內建的講，課程的紀錄不改。 */
export const builtInTutor = (tutor) => (isBuiltInTutor(tutor) ? tutor : DEFAULT_TUTOR);

/**
 * `new`：建立資料夾、寫 lesson.json 與 session_started。tutor 是呼叫端確認過的編號，沒給就用上次選的內建老師。
 * @param {{title?: string, mode?: string, input?: string | null, sources?: string[], tone?: string | null, tutor?: string | null, detail?: string | null, language?: string | null}} options
 */
export function createLesson({ title, mode = 'topic', input = null, sources = [], tone = null, tutor = null, detail = null, language = null }, cwd = process.cwd()) {
  if (typeof title !== 'string' || !title.trim()) throw new LessonError('缺少 --title');
  if (!LESSON_MODES.includes(mode)) throw new LessonError(`--mode 只能是 ${LESSON_MODES.join('、')}`);
  const resolved = sources.map((s) => {
    if (/^https?:\/\//.test(s)) return s;
    const abs = path.resolve(cwd, s);
    if (!fs.existsSync(abs)) throw new LessonError(`教材路徑不存在：${s}`);
    return abs;
  });
  openDataRoot(rootDir());
  const lessonsDir = path.join(rootDir(), 'lessons');
  fs.mkdirSync(lessonsDir, { recursive: true });
  const base = `${localDate()}-${slugify(title)}`;
  let id = base;
  let dir;
  for (let n = 2; ; n++) {
    dir = path.join(lessonsDir, id);
    try {
      fs.mkdirSync(dir);
      break;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      id = `${base}-${n}`;
    }
  }
  if (tutor !== null) savePreferences({ tutor });
  const createdAt = nowIso();
  const lesson = { id, title, mode, input, sources: resolved, tone, tutor: tutor ?? builtInTutor(preferredTutor()), ...(detail === null ? {} : { detail }), ...(language === null ? {} : { language }), createdAt, format: FORMAT };
  fs.writeFileSync(path.join(dir, FILES.lesson), JSON.stringify(lesson, null, 2) + '\n');
  const ev = { seq: 1, timestamp: createdAt, turn: 0, name: 'session_started' };
  fs.writeFileSync(path.join(dir, FILES.events), JSON.stringify(ev) + '\n');
  return { dir, cursor: 1 };
}

/** 確認是這一版讀得懂的白板課資料夾，回傳絕對路徑。 */
export function lessonDir(dir) {
  if (!dir) throw new LessonError('缺少白板課資料夾');
  const abs = path.resolve(dir);
  if (!fs.existsSync(path.join(abs, FILES.lesson))) throw new LessonError(`不是白板課資料夾（找不到 lesson.json）：${dir}`);
  readLessonHead(abs);
  return abs;
}

export function readLessonHead(dir) {
  const file = path.join(dir, FILES.lesson);
  const head = readSaved(file, JSON.parse);
  if (!head) throw new BrokenFile(file, '檔案不見了，或是空的');
  if (head.format !== FORMAT) throw new UnsupportedLesson();
  return head;
}

/** 終端機子命令寫入前：課已經被網頁接手，或網頁那邊正在寫時丟錯。 */
export function assertTerminalMayWrite(dir) {
  const home = readSaved(path.join(dir, FILES.home), JSON.parse);
  if (!home) return;
  if (home.takenOver) throw new LessonError('這堂課已經被網頁接手，請在首頁繼續上課', { status: 409 });
  if (['preparing', 'writing', 'closing'].includes(home.phase) && pidAlive(home.writerPid)) throw new LessonError('網頁那邊的老師正在寫這堂課，等它寫完再試', { status: 409 });
}

export function readBlueprint(dir) {
  const file = path.join(dir, FILES.blueprint);
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
}

/** 只讀以換行結尾的完整行，寫到一半的最後一行不算。 */
export function readJsonl(file) {
  return readSaved(file, (text) => text.slice(0, Math.max(0, text.lastIndexOf('\n'))).split('\n').filter(Boolean).map((l) => JSON.parse(l))) ?? [];
}

/** 在後面加幾行。上次寫到一半被關掉留下的半行先截掉，不然接在它後面會變成一行壞掉的。拿到鎖之後呼叫。 */
export function appendJsonl(file, items) {
  const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  if (text && !text.endsWith('\n')) writeFileAtomic(file, text.slice(0, text.lastIndexOf('\n') + 1));
  fs.appendFileSync(file, items.map((item) => `${JSON.stringify(item)}\n`).join(''));
}

export const readEvents = (dir) => readJsonl(path.join(dir, FILES.events));
export const readCommands = (dir) => readJsonl(path.join(dir, FILES.commands));

export const latestTurn = (commands) => commands.reduce((m, c) => Math.max(m, c.turn), 0);

/** 只送了前段（`turn --part`）、還沒以 ask 收尾的回合；沒有就是 0。 */
export function openTurn(history) {
  const latest = latestTurn(history);
  const closed = history.some((c) => c.turn === latest && (c.closing || c.do === 'ask'));
  return latest && !closed ? latest : 0;
}

/** 現在是不是下課了；下課後可以從網頁再繼續上。 */
export const hasEnded = (events) => events.findLast((e) => e.name === 'lesson_ended' || e.name === 'lesson_reopened')?.name === 'lesson_ended';

/** 下課之後從網頁再繼續上，還沒再下課；這時的複習包是上一次的。 */
export const isReopened = (events) => !hasEnded(events) && events.some((e) => e.name === 'lesson_reopened');

/** 先寫暫存檔再改名：寫到一半失敗時原檔不變。 */
export function writeFileAtomic(file, content, { mode } = {}) {
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, content, { mode });
  fs.renameSync(tmp, file);
}

// ---- 鎖 ----

const LOCK_WAIT_MS = 2000;
const STALE_MS = 10_000;

/** 程序還在嗎（kill 0 只探測、不送訊號）。 */
export function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM';
  }
}

function isStale(lockFile) {
  let content;
  let stat;
  try {
    stat = fs.statSync(lockFile);
    content = fs.readFileSync(lockFile, 'utf8');
  } catch (e) {
    // 鎖剛好被放掉：不是殘留的鎖，回去重新拿
    if (e.code === 'ENOENT') return false;
    throw e;
  }
  let info;
  try {
    info = JSON.parse(content);
  } catch {
    // 剛建立、還沒寫進內容的鎖：只看建立時間
    return Date.now() - stat.mtimeMs > STALE_MS;
  }
  const at = Date.parse(info.at);
  if (pidAlive(info.pid) && Date.now() - at <= STALE_MS) return false;
  // 讀完之後持有的程序可能才放掉鎖並結束，現在這個檔是下一個人的；內容沒變才是真的殘留
  try {
    return fs.readFileSync(lockFile, 'utf8') === content;
  } catch (e) {
    if (e.code === 'ENOENT') return false;
    throw e;
  }
}

function tryLock(dir) {
  const lockFile = path.join(dir, FILES.lock);
  try {
    const fd = fs.openSync(lockFile, 'wx');
    fs.writeSync(fd, JSON.stringify({ pid: process.pid, at: nowIso() }));
    fs.closeSync(fd);
    return true;
  } catch (e) {
    if (e.code !== 'EEXIST') throw e;
  }
  if (isStale(lockFile) && clearStale(lockFile)) return tryLock(dir);
  return false;
}

/** 清掉殘留的鎖；一次只有一個程序能清，不然後到的會清掉別人剛拿到的新鎖。別人正在清時回傳 false。 */
function clearStale(lockFile) {
  const guard = `${lockFile}.clearing`;
  try {
    fs.closeSync(fs.openSync(guard, 'wx'));
  } catch (e) {
    if (e.code !== 'EEXIST') throw e;
    // 清到一半被強制結束的：放太久就拿掉，下一輪再清
    const since = fs.statSync(guard, { throwIfNoEntry: false })?.mtimeMs;
    if (since !== undefined && Date.now() - since > STALE_MS) fs.rmSync(guard, { force: true });
    return false;
  }
  try {
    if (isStale(lockFile)) fs.rmSync(lockFile, { force: true });
    return true;
  } finally {
    fs.rmSync(guard, { force: true });
  }
}

function unlock(dir) {
  fs.rmSync(path.join(dir, FILES.lock), { force: true });
}

const LOCK_BUSY = '拿不到鎖：有其他程序正在寫這堂課，請再試一次';

const sleepSync = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** 終端機的子命令用：同步拿鎖，拿不到就丟 503；拿到之後才看網頁那邊有沒有在寫，中間不會有人插進來。 */
export function withLockSync(dir, fn) {
  const deadline = Date.now() + LOCK_WAIT_MS;
  while (!tryLock(dir)) {
    if (Date.now() > deadline) throw new LessonError(LOCK_BUSY, { status: 503 });
    sleepSync(15 + Math.random() * 20);
  }
  try {
    assertTerminalMayWrite(dir);
    return fn();
  } finally {
    unlock(dir);
  }
}

/** server 用：非同步重試，不卡住事件迴圈。 */
export async function withLock(dir, fn) {
  const deadline = Date.now() + LOCK_WAIT_MS;
  while (!tryLock(dir)) {
    if (Date.now() > deadline) throw new LessonError(LOCK_BUSY, { status: 503 });
    await new Promise((r) => setTimeout(r, 15 + Math.random() * 20));
  }
  try {
    return fn();
  } finally {
    unlock(dir);
  }
}

/** 終端機那邊的白板 server 用：網頁接手之後，還開著的白板頁也寫不進來。 */
export const withTerminalLock = (dir, fn) => withLock(dir, () => {
  assertTerminalMayWrite(dir);
  return fn();
});

/** 拿到鎖之後呼叫：配發 seq、timestamp、turn 並一次寫入。 */
export function appendEventLocked(dir, fields) {
  const evs = readEvents(dir);
  const seq = (evs.length ? evs[evs.length - 1].seq : 0) + 1;
  const ev = { seq, timestamp: nowIso(), turn: latestTurn(readCommands(dir)), ...fields };
  appendJsonl(path.join(dir, FILES.events), [ev]);
  return ev;
}
