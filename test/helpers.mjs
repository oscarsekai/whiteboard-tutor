// 測試共用：暫存根目錄、跑子命令、讀白板課資料夾。
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const skillDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const bin = path.join(skillDir, 'bin', 'whiteboard.mjs');

/** 這個程序自己開的暫存資料夾。只刪記在這裡的，不用名字去找：別的測試可能正在用。 */
const opened = [];
/** 有的測試把資料夾鎖成不能寫，中途失敗時沒有改回來：刪之前先打開。不跟著符號連結走。 */
function unlock(dir) {
  fs.chmodSync(dir, 0o700);
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) if (e.isDirectory()) unlock(path.join(dir, e.name));
}
function remove(dir) {
  const rm = () => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  try {
    rm();
  } catch {
    unlock(dir);
    rm();
  }
}
function removeOpened() {
  for (const dir of opened.splice(0)) {
    try {
      remove(dir);
    } catch (e) {
      console.error(`暫存資料夾沒刪掉：${e.message}`);
    }
  }
}
process.on('exit', removeOpened);
// 被停掉時預設不會走到 exit
for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143]]) process.once(signal, () => process.exit(code));

/** 開一個暫存資料夾，回傳真正的位置；程序結束時刪掉，測試失敗也一樣。root 是開在哪裡。錯誤：開不了就丟出；刪不掉只印出來。 */
export function tempDir(prefix = 'wb-test-', root = os.tmpdir()) {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync(root), prefix));
  opened.push(dir);
  return dir;
}

/** 每個測試一個新的根目錄，回傳跑子命令的工具。 */
export function makeHome() {
  const home = tempDir();
  // HOME 指到暫存資料夾、拿掉 GEMINI_API_KEY：測試永遠讀不到本機真的 key，不會打到真的生圖服務
  const env = { ...process.env, WHITEBOARD_TUTOR_HOME: home, HOME: home };
  delete env.GEMINI_API_KEY;
  delete env.WHITEBOARD_TUTOR_IMAGE_ENDPOINT;
  delete env.WHITEBOARD_TUTOR_IMAGE_MODEL;
  // 指到真的登入檔的設定也拿掉
  delete env.CLAUDE_CONFIG_DIR;
  delete env.CODEX_HOME;
  const run = (args, { input, cwd } = {}) => {
    const r = spawnSync(process.execPath, [bin, ...args], { encoding: 'utf8', env, input, cwd });
    return { status: r.status, stdout: r.stdout, stderr: r.stderr };
  };
  const start = (args, { input } = {}) => {
    const child = spawn(process.execPath, [bin, ...args], { env, stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'] });
    child.stdin?.end(input);
    return child;
  };
  return { home, env, run, start };
}

/**
 * 像剛下載的專案：只有版本控制裡的檔案，沒有建置過的前端；套件用這裡裝好的。
 * installed 是 false 時像還沒跑過 npm install。
 */
export function freshCopy({ installed = true } = {}) {
  const dir = tempDir('wb-fresh-');
  const listed = execFileSync('git', ['ls-files', '-co', '--exclude-standard'], { cwd: skillDir, encoding: 'utf8' }).split('\n');
  const files = listed.filter((f) => f && fs.existsSync(path.join(skillDir, f)));
  for (const f of files) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.copyFileSync(path.join(skillDir, f), path.join(dir, f));
  }
  if (installed) fs.symlinkSync(path.join(skillDir, 'node_modules'), path.join(dir, 'node_modules'));
  return dir;
}

export function today() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function readJsonl(file) {
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
}

export const events = (dir) => readJsonl(path.join(dir, 'events.jsonl'));
export const commands = (dir) => readJsonl(path.join(dir, 'commands.jsonl'));

/** 一份合格的教案；parts 是 {標題: 內容}，換掉那幾段。 */
export const PLAN_PARTS = {
  學完能做到什麼: '講得出 Redis 為什麼快',
  從哪個問題開始: '單執行緒為什麼比多執行緒快？',
  一路用的例子: '美食街只有一個收銀台',
  講解順序和配圖: '- 資料在記憶體，配一張管線的結構圖\n- 紅色是瓶頸，藍色是核心，綠色是資料流',
  容易想錯的地方: '「單執行緒一定慢」：瓶頸其實在 I/O',
  換個情境考你: '為什麼 Node.js 也是單執行緒？',
  查證來源: 'https://redis.io/docs/\n/tmp/notes.pdf',
  完整解答: '假設每秒 10 萬次請求、每次 0.01 毫秒，單執行緒 1 秒內做得完（100000 × 0.01ms = 1s）。\nNode.js 靠 event loop 等 I/O。',
};
export const plan = (parts = {}) =>
  `${Object.entries({ ...PLAN_PARTS, ...parts })
    .map(([title, text]) => `## ${title}\n${text}`)
    .join('\n\n')}\n`;
export const VALID_BLUEPRINT = plan();

/** 建一堂課並寫好教案，回傳資料夾。 */
export function newLesson(h, title = 'Redis 為什麼快？', { plan = true } = {}) {
  const r = h.run(['new', '--title', title]);
  if (r.status !== 0) throw new Error(`new 失敗：${r.stderr}`);
  const { dir } = JSON.parse(r.stdout);
  if (plan) {
    const p = h.run(['plan', dir, '-'], { input: VALID_BLUEPRINT });
    if (p.status !== 0) throw new Error(`plan 失敗：${p.stderr}`);
  }
  return dir;
}

export const jsonl = (cmds) => cmds.map((c) => JSON.stringify(c)).join('\n') + '\n';

export const choices = (options = ['繼續', '換個例子'], about = 'next') => ({ do: 'ask', about, options });
export const write = (id, html, board = 'redis_arch', title) => ({
  do: 'note',
  id,
  board,
  ...(title ? { title } : {}),
  place: 'body',
  html,
});
/** 題目：以考題或自己寫結尾的回合一定要有。 */
export const question = (id, html = '<p>選哪一個？</p>', board = 'redis_arch', title) => ({
  ...write(id, html, board, title),
  place: 'question',
});
export const say = (words) => ({ do: 'say', words });

const turnArgs = (dir, { final = false, part = false }) => ['turn', dir, '-', ...(final ? ['--final'] : []), ...(part ? ['--part'] : [])];

/** 送一回合並確定成功。等的時候整個測試程式都卡住，同時測好幾堂課時用 sendTurnInBackground。 */
export function sendTurn(h, dir, cmds, options = {}) {
  const r = h.run(turnArgs(dir, options), { input: jsonl(cmds) });
  if (r.status !== 0) throw new Error(`turn 失敗：${r.stderr}`);
  return JSON.parse(r.stdout);
}

/** 同 sendTurn，等的時候不卡住別堂課：卡住時別堂課等東西的時限照樣在走，電腦一慢就會誤判成等不到。 */
export async function sendTurnInBackground(h, dir, cmds, options = {}) {
  const child = h.start(turnArgs(dir, options), { input: jsonl(cmds) });
  let stderr = '';
  child.stdout.resume();
  child.stderr.on('data', (d) => (stderr += d));
  const status = await new Promise((resolve) => child.on('close', resolve));
  if (status !== 0) throw new Error(`turn 失敗：${stderr}`);
}

/**
 * 在背景跑 wait，回傳 {done: Promise<{status, stdout, events, cursor}>}。
 * 沒指定時最多等 10 秒：前面的步驟失敗、事件沒來時，測試會失敗而不是一直等下去。
 */
export function waitInBackground(h, args) {
  const child = h.start(['wait', ...args, ...(args.includes('--timeout') ? [] : ['--timeout', '10'])]);
  let stdout = '';
  child.stdout.on('data', (d) => (stdout += d));
  const done = new Promise((resolve) => child.on('close', (status) => {
    const lines = stdout.split('\n').filter(Boolean).map((l) => JSON.parse(l));
    resolve({ status, stdout, events: lines.slice(0, -1), cursor: lines.at(-1)?.cursor });
  }));
  return { done };
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 等到條件成立並回傳它的值；逾時丟錯。 */
export async function until(fn, what = '條件', timeout = 15_000) {
  const deadline = Date.now() + timeout;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > deadline) throw new Error(`等不到：${what}`);
    await new Promise((r) => setTimeout(r, 30));
  }
}
/** 一道閘門：老師停在 wait()，測試呼叫 open() 才繼續。 */
export function gate() {
  let open;
  const opened = new Promise((r) => (open = r));
  return { open, wait: () => opened };
}
