// 首頁的 HTTP：進門檢查、契約表的 API、推送、前端成品。上課的事都轉給課程庫與上課流程。
import fs from 'node:fs';
import path from 'node:path';
import { Hono, type Context, type MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { getCookie, setCookie } from 'hono/cookie';
import { streamSSE } from 'hono/streaming';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import type { z } from 'zod';
import { FlowProblem, type Classroom } from '../classroom/index.ts';
import type { Library } from '../library/index.ts';
import { LessonError, UnsupportedLesson } from '../library/errors.ts';
import { preferredLanguage, savePreferences } from '../library/preferences.ts';
import { TutorProblem } from '../library/tutors.ts';
import { MaterialProblem } from '../library/uploads.ts';
import { enterCsp, frameCsp, newNonce, pageCsp } from '../page/limits.ts';
import { framePage } from '../page/page.ts';
import { BrokenFile } from '../files/index.ts';
import { FRAME_PATH } from '../../shared/board/interactive.ts';
import { PAGE_TOKEN_HEADER, PAGE_TOKEN_KEY } from '../../shared/page-token.ts';
import type { ApiProblem, Language, Update } from '../../shared/lesson.ts';
import { MATERIAL_PROBLEMS } from '../../shared/materials.ts';
import { MATERIAL_MAX_BYTES } from '../../shared/rules.ts';
import { inputs } from '../../shared/schemas/home-requests.ts';
import { shortTitle } from '../../shared/title.ts';
import { SourceProblem, type Teachers } from '../teacher/index.ts';
import type { HomeKey } from './key.ts';

const COOKIE_DAYS = 400; // 瀏覽器允許的上限
const PING_MS = 15_000;
/** 附教材的請求最大多少：檔案轉成 base64 多三分之一，再留一倍，稍微超過的才說得出是檔案太大。 */
const UPLOAD_MAX_BYTES = MATERIAL_MAX_BYTES * 2.7;
/** 還沒進首頁就看得到的那幾頁，照代碼對英文；中文就是錯誤本身的說明。 */
const ENGLISH_PAGES: Record<string, string> = {
  no_entry: 'Run npm start in the Whiteboard Tutor folder. The home page opens in your default browser. If you use another browser, paste the address printed in the terminal.',
  wrong_host: 'Open the address printed in the terminal.', wrong_origin: 'Requests from other sites are not accepted.', not_found: 'There is nothing here.',
  broken_file: 'A saved file could not be read. The terminal running npm start shows which one.', no_review: 'This lesson isn’t finished yet, so there is no review file.', unsupported_format: 'This version can’t open this lesson.',
};
const ENGLISH_PAGE_DEFAULT = 'Something went wrong. Please try again.';
const USED_LINK = 'This link has already been used. ';
const HOW_TO_OPEN = '在白板家教的資料夾裡執行 npm start，會自動用預設瀏覽器打開首頁。如果你用的是別的瀏覽器，把終端機印出的網址貼過來。';
const TYPES: Record<string, string> = {
  html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf', svg: 'image/svg+xml', png: 'image/png',
};
const LESSON_ERRORS = new Map<number, { status: ContentfulStatusCode; code: string }>([
  [400, { status: 400, code: 'invalid' }], [404, { status: 404, code: 'not_found' }], [409, { status: 409, code: 'bad_status' }], [503, { status: 503, code: 'busy' }],
]);
const SOURCE_ERRORS: Record<string, ContentfulStatusCode> = { not_found: 404, teacher_unavailable: 409, check_failed: 409, no_teacher: 409, timeout: 409, failed: 409, replaced: 409 };

/** 進不來、做不到時的原因。 */
class Refusal extends Error {
  status: ContentfulStatusCode;
  code: string;
  constructor(status: ContentfulStatusCode, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** 網頁送來的資料合不合格式。只在這裡轉成 400：我們自己的存檔不合格式是程式這邊的錯。 */
function checked<T>(schema: z.ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data);
  if (!result.success) throw new Refusal(400, 'invalid', '送來的資料格式不對');
  return result.data;
}

const notePage = (language: Language, title: string, text: string): string => `<!DOCTYPE html><html lang="${language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${language === 'en' ? 'Whiteboard Tutor' : '白板家教'}</title>
<style>body{margin:0;min-height:100vh;display:grid;place-content:center;gap:8px;padding:24px;text-align:center;font:18px/1.6 -apple-system,BlinkMacSystemFont,'PingFang TC','Noto Sans TC',sans-serif;color:#2a3140;background:#fbf8f0}h1{margin:0;font-size:26px}p{margin:0}</style></head><body><h1>${title}</h1><p>${text}</p></body></html>`;

/** 進門那一頁：把權杖存進 localStorage 就轉到首頁；瀏覽器不給存時才看得到說明。token、nonce 都只有十六進位字。 */
const enterPage = (token: string, nonce: string): string => notePage('zh-Hant', '瀏覽器不給存資料', '請在瀏覽器設定允許這個網址存資料，再執行一次 npm start。</p><p lang="en">Allow this address to store data in your browser settings, then run npm start again.')
  .replace('</head><body>', '<style>body[hidden]{display:none}</style></head><body hidden>')
  .replace('</body>', `<script nonce="${nonce}">try { localStorage.setItem("${PAGE_TOKEN_KEY}", "${token}"); location.replace("/"); } catch { document.body.hidden = false; }</script></body>`);

/** 錯誤頁用哪種語言：選過的照選的，沒有就照瀏覽器排第一的語言；瀏覽器沒說是中文。 */
const pageLanguage = (c: Context): Language => preferredLanguage() ?? (/^\s*(?!zh\b)[a-z]/i.test(c.req.header('accept-language') ?? '') ? 'en' : 'zh-Hant');

export interface HomeParts { library: Library; classroom: Classroom; teachers: Teachers; key: HomeKey; webDir: string; port: () => number }

export function homeApp({ library, classroom, teachers, key, webDir, port }: HomeParts) {
  const app = new Hono();
  const web = new Map(fs.readdirSync(webDir, { recursive: true, encoding: 'utf8' }).filter((f) => fs.statSync(path.join(webDir, f)).isFile()).map((f) => [`/${f.split(path.sep).join('/')}`, path.join(webDir, f)]));
  const cookieOf = (c: Context): string | undefined => getCookie(c, key.cookieName);
  const hasCookie = (c: Context): boolean => key.cookieOk(cookieOf(c));

  const refuse = (c: Context, status: ContentfulStatusCode, error: ApiProblem['error']) => {
    c.header('cache-control', 'no-store');
    if (c.req.path.startsWith('/api/')) return c.json({ error } satisfies ApiProblem, status);
    if (pageLanguage(c) === 'en') return c.html(notePage('en', status === 401 ? 'Open it from the terminal' : 'This page can’t be opened', `${error.code === 'no_entry' && c.req.path === '/enter' ? USED_LINK : ''}${ENGLISH_PAGES[error.code] ?? ENGLISH_PAGE_DEFAULT}`), status);
    return c.html(notePage('zh-Hant', status === 401 ? '要從終端機打開' : '打不開這一頁', error.message), status);
  };

  app.onError((e, c) => {
    if (e instanceof Refusal || e instanceof FlowProblem) return refuse(c, e.status, { code: e.code, message: e.message, ...('items' in e && e.items ? { items: e.items } : {}) });
    if (e instanceof TutorProblem) return refuse(c, e.status, { code: e.code, message: e.message });
    if (e instanceof UnsupportedLesson) return refuse(c, 409, { code: 'unsupported_format', message: e.message });
    if (e instanceof MaterialProblem) return refuse(c, 400, { code: e.code, message: e.message });
    const known = e instanceof LessonError ? LESSON_ERRORS.get(e.status) : undefined;
    if (known) return refuse(c, known.status, { code: known.code, message: e.message });
    if (e instanceof SourceProblem) return refuse(c, SOURCE_ERRORS[e.code] ?? 400, { code: e.code, message: e.message, ...(e.items ? { items: e.items } : {}) });
    process.stderr.write(`${c.req.method} ${c.req.path} 出錯：${e.stack ?? e}\n`);
    if (e instanceof BrokenFile) return refuse(c, 500, { code: 'broken_file', message: '存檔讀不出來，執行 npm start 的終端機裡寫了是哪一個檔' });
    return refuse(c, 500, { code: 'server_error', message: '程式出錯，請再試一次' });
  });
  app.notFound((c) => refuse(c, 404, { code: 'not_found', message: '沒有這個位置' }));

  // ---- 進門 ----
  app.use(async (c, next) => {
    c.header('referrer-policy', 'no-referrer');
    c.header('x-content-type-options', 'nosniff');
    const here = `127.0.0.1:${port()}`;
    c.header('content-security-policy', pageCsp({ origin: `http://${here}`, script: "'self'" }));
    if (c.req.header('host') !== here) throw new Refusal(403, 'wrong_host', `請用 http://${here} 打開`);
    const origin = c.req.header('origin');
    if (origin !== undefined && origin !== `http://${here}`) throw new Refusal(403, 'wrong_origin', '不接受其他網站送來的請求');
    await next();
  });

  app.get('/enter', (c) => {
    const fresh = key.useCode(c.req.query('code') ?? '');
    if (!fresh) {
      if (!hasCookie(c)) throw new Refusal(401, 'no_entry', `這個網址已經用過了。${HOW_TO_OPEN}`);
      return c.redirect('/');
    }
    let token = key.pageToken(cookieOf(c));
    if (token === null) {
      const made = key.newCookie();
      token = made.pageToken;
      // Lax：從別的程式點網址進來時才帶得到。會改資料的請求另外檢查 Origin 與網頁權杖
      setCookie(c, key.cookieName, made.cookie, { httpOnly: true, sameSite: 'Lax', path: '/', maxAge: COOKIE_DAYS * 86_400 });
    }
    // 權杖不經過網址：網址誰都能導過來，收網址裡的就會被換成假的
    const nonce = newNonce();
    c.header('content-security-policy', enterCsp(nonce));
    c.header('cache-control', 'no-store');
    return c.html(enterPage(token, nonce));
  });
  app.use('/api/*', async (c, next) => {
    // 只收 JSON：別的網站的表單送不出這種格式
    if (['POST', 'PUT', 'PATCH'].includes(c.req.method) && !/^application\/json\b/i.test(c.req.header('content-type') ?? '')) throw new Refusal(415, 'wrong_type', '只接受 JSON');
    await next();
  });
  const body = async <T>(c: Context, schema: z.ZodType<T>): Promise<T> => {
    let data: unknown;
    try {
      data = await c.req.json();
    } catch {
      throw new Refusal(400, 'invalid', '不是合法的 JSON');
    }
    return checked(schema, data);
  };
  /** 再執行一次 npm start 的那個程序來要新的代碼；它讀得到鑰匙，但不把鑰匙送過來。 */
  app.post('/api/enter', async (c) => {
    if (!key.proofOk(port(), await body(c, inputs.enter))) throw new Refusal(401, 'no_entry', '鑰匙不對');
    return c.json({ codes: [key.newCode(), key.newCode()] });
  });
  app.use(async (c, next) => {
    if (!hasCookie(c)) throw new Refusal(401, 'no_entry', HOW_TO_OPEN);
    if (c.req.path.startsWith('/api/')) c.header('cache-control', 'no-store');
    await next();
  });
  /** 只有 cookie 不夠：別的 port 的程式也收得到它。改資料，以及看老師設定（會啟動老師的程式），都要網頁權杖。 */
  const needsPageToken: MiddlewareHandler = async (c, next) => {
    if (!key.pageTokenOk(cookieOf(c), c.req.header(PAGE_TOKEN_HEADER))) throw new Refusal(401, 'no_entry', HOW_TO_OPEN);
    await next();
  };
  app.use('/api/*', (c, next) => (c.req.method === 'GET' ? next() : needsPageToken(c, next)));
  app.use('/api/teachers/*', needsPageToken);

  // ---- 課程 ----
  app.get('/api/lessons', (c) => c.json(library.list({ query: c.req.query('q') ?? '', trash: c.req.query('trash') === '1' })));
  app.post('/api/lessons', async (c) => {
    const input = await body(c, inputs.newLesson);
    if (input.tutor !== null) library.tutors.mustExist(input.tutor);
    const id = await classroom.start(input);
    return c.json({ id, status: library.read(id).status }, 201);
  });
  app.get('/api/lessons/:id', async (c) => {
    const id = c.req.param('id');
    return c.json({ lesson: await classroom.view(id), blueprint: classroom.blueprint(id) });
  });
  app.patch('/api/lessons/:id', async (c) => {
    const id = c.req.param('id');
    const change = await body(c, inputs.lesson);
    if ('title' in change) await classroom.rename(id, change.title);
    else if ('tutor' in change) await classroom.setTutor(id, change.tutor);
    else await classroom.setTeacher(id, change.teacher, change.confirmed);
    return c.json(await classroom.view(id));
  });
  app.post('/api/lessons/:id/takeover', async (c) => {
    const id = c.req.param('id');
    await classroom.takeover(id);
    return c.json(await classroom.view(id));
  });
  app.delete('/api/lessons/:id', async (c) => {
    await classroom.trash(c.req.param('id'));
    return c.body(null, 204);
  });
  /** 這兩支要帶清單上的刪除時間，對不上就是另一堂課。移回時名稱已經被別堂課用掉會換一個 id，照回傳的為準。 */
  app.post('/api/lessons/:id/restore', async (c) => c.json(await classroom.view(library.restore(c.req.param('id'), (await body(c, inputs.deleted)).deletedAt))));
  app.delete('/api/trash/:id', (c) => {
    library.purge(c.req.param('id'), checked(inputs.deleted, c.req.query()).deletedAt);
    return c.body(null, 204);
  });
  app.post('/api/lessons/:id/events', async (c) => {
    const { confirmed, ...event } = await body(c, inputs.event);
    return c.json({ seq: await classroom.post(c.req.param('id'), event, confirmed) });
  });
  app.put('/api/lessons/:id/seen', async (c) => {
    classroom.see(c.req.param('id'), (await body(c, inputs.seen)).seen);
    return c.body(null, 204);
  });
  app.get('/api/lessons/:id/stream', async (c) => {
    const id = c.req.param('id');
    // 斷線重連時瀏覽器會帶上最後收到的那一條
    const from = Number(c.req.header('last-event-id') ?? c.req.query('from') ?? 0) || 0;
    const waiting: Update[] = [];
    let wake: () => void = () => {};
    // 開始推送之前先把課讀好：不存在、存檔壞掉時才回得了錯誤，不然瀏覽器會當成斷線一直重連
    const stop = await classroom.subscribe(id, from, (u) => {
      waiting.push(u);
      wake();
    });
    return streamSSE(c, async (stream) => {
      let open = true;
      stream.onAbort(() => {
        open = false;
        wake();
      });
      await stream.write('retry: 1000\n\n');
      const ping = setInterval(() => void stream.write(': ping\n\n'), PING_MS);
      try {
        while (open) {
          const u = waiting.shift();
          if (u) await stream.writeSSE({ data: JSON.stringify(u), ...(u.type === 'command' ? { id: String(u.index) } : {}) });
          else await new Promise<void>((r) => (wake = r));
        }
      } finally {
        clearInterval(ping);
        stop();
      }
    });
  });
  app.get('/api/lessons/:id/review', async (c) => {
    const id = c.req.param('id');
    const file = await classroom.review(id);
    const name = encodeURIComponent(`${shortTitle(library.read(id).head.title)}.html`).replace(/['()*]/g, (x) => `%${x.charCodeAt(0).toString(16).toUpperCase()}`);
    return c.body(new Uint8Array(fs.readFileSync(file)), 200, { 'content-type': TYPES.html, 'content-disposition': `attachment; filename="review.html"; filename*=UTF-8''${name}` });
  });
  app.get('/api/lessons/:id/assets/:name', (c) => {
    const found = classroom.asset(c.req.param('id'), c.req.param('name'));
    if (!found) throw new Refusal(404, 'not_found', '沒有這張插圖');
    return c.body(new Uint8Array(fs.readFileSync(found.file)), 200, { 'content-type': found.mimeType });
  });

  // ---- 教材 ----
  app.post('/api/materials', bodyLimit({ maxSize: UPLOAD_MAX_BYTES, onError: (c) => refuse(c, 400, { code: 'too_big', message: MATERIAL_PROBLEMS.too_big }) }), async (c) => {
    const { confirmed, ...input } = await body(c, inputs.material);
    return c.json(input.lessonId === undefined ? await classroom.attach(input, c.req.raw.signal) : await classroom.addMaterial(input.lessonId, input, confirmed), 201);
  });
  /** 給 lesson 是移除那堂課的一份，沒給是還沒開課的。 */
  app.delete('/api/materials/:id', async (c) => {
    const lesson = c.req.query('lesson');
    const id = c.req.param('id');
    if (!(lesson === undefined ? classroom.detach(id) : await classroom.removeMaterial(lesson, id))) throw new Refusal(404, 'not_found', '沒有這份教材');
    return c.body(null, 204);
  });

  // ---- 老師（講話的人物） ----
  app.get('/api/preferences', (c) => c.json(library.tutors.preferences()));
  app.put('/api/preferences', async (c) => {
    const change = await body(c, inputs.preferences);
    if (change.tutor !== undefined) library.tutors.mustExist(change.tutor);
    savePreferences(change);
    return c.json(library.tutors.preferences());
  });
  app.post('/api/tutors', async (c) => {
    const { formId, ...input } = await body(c, inputs.newTutor);
    const { tutor, fresh } = library.tutors.create(formId, input);
    return c.json(tutor, fresh ? 201 : 200);
  });
  app.post('/api/tutors/try', async (c) => {
    const { lessonId, ...voice } = await body(c, inputs.tryTutor);
    return c.json({ text: await classroom.tryVoice(voice, lessonId ?? null, c.req.raw.signal) });
  });
  app.put('/api/tutors/:id', async (c) => c.json(library.tutors.update(c.req.param('id'), await body(c, inputs.tutor))));
  app.delete('/api/tutors/:id', (c) => {
    library.tutors.remove(c.req.param('id'));
    return c.body(null, 204);
  });

  // ---- 老師來源（AI） ----
  app.use('/api/teachers/*', async (c, next) => {
    await next();
    if (c.req.method !== 'GET') classroom.teachersChanged();
  });
  app.get('/api/teachers', async (c) => c.json(await teachers.list()));
  app.post('/api/teachers', async (c) => c.json(await teachers.save(null, await body(c, inputs.teacher)), 201));
  app.put('/api/teachers/default', async (c) => {
    const { id, ...choice } = await body(c, inputs.defaultTeacher);
    await teachers.setDefault({ sourceId: id, ...choice });
    return c.json(await teachers.list());
  });
  app.post('/api/teachers/:id/test', async (c) => c.json(await teachers.test(c.req.param('id'), (await body(c, inputs.teacherTest)).input)));
  app.get('/api/teachers/:id/models', async (c) => c.json({ models: await teachers.models(c.req.param('id')) }));
  app.delete('/api/teachers/:id', async (c) => {
    teachers.remove(c.req.param('id'));
    return c.json(await teachers.list());
  });
  app.put('/api/teachers/:id', async (c) => c.json(await teachers.save(c.req.param('id'), await body(c, inputs.teacher))));

  // ---- 前端 ----
  app.get(FRAME_PATH, (c) => {
    const nonce = newNonce();
    c.header('content-security-policy', frameCsp(nonce));
    c.header('cache-control', 'no-store'); // 每次都要新的值
    return c.html(framePage(nonce));
  });
  app.get('*', (c) => {
    if (c.req.path.startsWith('/api/')) return c.notFound();
    const asked = web.get(c.req.path);
    if (!asked && path.extname(c.req.path)) return c.notFound();
    // 前端自己的網址都給同一頁，由它決定畫什麼
    const file = asked ?? path.join(webDir, 'index.html');
    const language = preferredLanguage();
    // 選過的語言寫在頁面上：網頁第一次畫就是對的，不用等 API
    const content = !asked && language ? fs.readFileSync(file, 'utf8').replace(/<html lang="[^"]*"/, `<html lang="${language}" data-language="${language}"`) : new Uint8Array(fs.readFileSync(file));
    return c.body(content, 200, {
      'content-type': TYPES[path.extname(file).slice(1)] ?? 'application/octet-stream',
      'cache-control': c.req.path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    });
  });
  return app;
}
