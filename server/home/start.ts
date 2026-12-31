// npm start：找已經在跑的首頁，沒有就開一個，再打開瀏覽器。
import { spawn } from 'node:child_process';
import http from 'node:http';
import { createAdaptorServer } from '@hono/node-server';
import { enterCodes } from '../../shared/schemas/home-requests.ts';
import { openClassroom } from '../classroom/index.ts';
import { readApiKey } from '../classroom/image-key.ts';
import { readTimes } from '../classroom/settings.ts';
import { checkNextCommand } from '../classroom/turn.ts';
import { openLibrary } from '../library/index.ts';
import { rootDir } from '../library/preferences.ts';
import { openUploads } from '../library/uploads.ts';
import { openTeachers } from '../teacher/index.ts';
import { homeApp } from './app.ts';
import { claimHome, type RunningHome } from './claim.ts';
import { isErrno } from '../files/index.ts';
import { openKey, type HomeKey } from './key.ts';
import { builtPages } from '../page/build.ts';
import { openPages } from '../page/page.ts';
import { sourceVersion } from '../page/source.ts';
import { openReviews } from '../review/review.ts';
import { StartProblem } from './startProblem.ts';

const DEFAULT_PORT = 4317;
/** 給學習者看的訊息：中文一行、英文一行。 */
const say = (chinese: string, english: string) => process.stdout.write(`${chinese}\n${english}\n`);
const enterUrl = (port: number, code: string): string => `http://127.0.0.1:${port}/enter?code=${code}`;

/** 用系統預設的瀏覽器打開；BROWSER 指定別的程式，none 代表不打開。打不開時照終端機印的網址自己開就好。 */
function openBrowser(url: string): void {
  const program = process.env.BROWSER || (process.platform === 'darwin' ? 'open' : 'xdg-open');
  if (program === 'none') return;
  const failed = () => say('沒辦法自動打開瀏覽器，請自己打開上面的網址。', 'Can’t open the browser. Please open the address above yourself.');
  spawn(program, [url], { stdio: 'ignore', detached: true }).on('error', failed).unref();
}

/** 自動打開的分頁和印出來的網址各用一個代碼。 */
function show(port: number, [printed, opened]: string[]): void {
  say(`白板家教：${enterUrl(port, printed)}`, 'Whiteboard Tutor is running at the address above.');
  say('這個網址只能用一次；要在別的瀏覽器打開，再執行一次 npm start。',
    'This address works only once. To open it in another browser, run npm start again.');
  openBrowser(enterUrl(port, opened));
}

async function joinRunning(running: RunningHome, key: HomeKey, version: string): Promise<void> {
  const { pid, port } = running;
  const res = await fetch(`http://127.0.0.1:${port}/api/enter`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(key.proof(port)),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new StartProblem(`首頁（程序 ${pid}）沒有回應，請先關掉它再試一次`,
    `the home page (process ${pid}) isn’t responding. Stop it first, then try again.`);
  const { codes } = enterCodes.parse(await res.json());
  say('首頁已經在跑了，直接打開。', 'The home page is already running. Opening it now.');
  if (running.version !== version) {
    say(`提醒：正在跑的是舊版程式。請先關掉它（程序 ${pid}，在那個終端機按 Ctrl+C），再執行一次 npm start。`,
      `Note: an older version is still running. Stop it first (process ${pid}, press Ctrl+C in its terminal), then run npm start again.`);
  }
  show(port, codes);
}

function listen(server: http.Server, port: number): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      server.off('error', reject);
      const address = server.address();
      if (address === null || typeof address === 'string') reject(new Error('沒有拿到 port'));
      else resolve(address.port);
    });
  });
}

export async function startHome({ port }: { port?: number }): Promise<void> {
  const root = rootDir();
  const key = openKey(root);
  const version = await sourceVersion();
  const claimed = await claimHome(root, version);
  if ('running' in claimed) return joinRunning(claimed.running, key, version);
  const { claim } = claimed;
  process.on('exit', claim.release);

  const built = await builtPages({ version, dataRoot: root, logLevel: 'warn', onBuild: () =>
    say('正在準備網頁，第一次會久一點…', 'Getting the pages ready. The first time takes a little longer…') });
  const reviews = openReviews(openPages(built.board));
  const times = readTimes();
  const library = openLibrary(root);
  const uploads = openUploads(root, times.material);
  const teachers = openTeachers(root, {
    hasImageKey: () => Boolean(readApiKey()), checkCommand: checkNextCommand,
    checkMs: times.check, modelsMs: times.models, voiceMs: times.voice,
  });
  teachers.cleanUp();
  uploads.sweep();
  const classroom = openClassroom({ library, uploads, reviews, teachers, times });

  let actual = 0;
  const app = homeApp({ library, classroom, teachers, key, webDir: built.home, port: () => actual });
  const server = createAdaptorServer({ fetch: app.fetch });
  if (!(server instanceof http.Server)) throw new Error('首頁只用一般的 HTTP');
  const wanted = port ?? DEFAULT_PORT;
  try {
    actual = await listen(server, wanted);
  } catch (e) {
    if (!isErrno(e, 'EADDRINUSE')) throw e;
    actual = await listen(server, 0);
    say(`port ${wanted} 被別的程式占用，改用 ${actual}。`, `Port ${wanted} is used by another program. Using ${actual} instead.`);
  }
  claim.listening(actual);
  classroom.recover();

  let stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    server.close();
    Promise.all([classroom.close(), teachers.close()]).then(() => process.exit(0), (e) => {
      process.stderr.write(`關閉時出錯：\nSomething went wrong while closing:\n${e instanceof Error ? e.stack : e}\n`);
      process.exit(1);
    });
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  show(actual, [key.newCode(), key.newCode()]);
  say('要關掉時在這裡按 Ctrl+C。', 'To stop it, press Ctrl+C here.');
}
