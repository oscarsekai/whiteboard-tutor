// 白板頁的每一個網址。
import type http from 'node:http';
import { FRAME_PATH } from '../../shared/board/interactive.ts';
import { MATERIAL_MAX_BYTES } from '../../shared/rules.ts';
import { materialFileRequest, materialUrlRequest } from '../../shared/schemas/terminal-requests.ts';
import { mustFit } from '../classroom/messages.ts';
import { postEvent, postTutor } from '../classroom/terminal.ts';
import { learnerBlueprint } from '../library/blueprint.ts';
import { LessonError } from '../library/errors.ts';
import { builtInTutor } from '../library/preferences.ts';
import { readLessonHead } from '../library/store.ts';
import { fontReply, framed, pictureReply, type Reply } from '../http/files.ts';
import { newNonce, pageCsp } from '../page/limits.ts';
import type { Pages } from '../page/page.ts';
import type { Feed } from './feed.ts';
import { addMaterialFile, addMaterialUrl } from './materials.ts';
import { readJson, readUpload, whyRefused } from './requests.ts';

const HTML = 'text/html; charset=utf-8';

function send(res: http.ServerResponse, status: number, body: object): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}
function sendFile(res: http.ServerResponse, { headers, body }: Reply): void {
  res.writeHead(200, headers);
  res.end(body);
}
function sendPage(res: http.ServerResponse, html: string, headers: Record<string, string> = {}): void {
  res.writeHead(200, { 'content-type': HTML, 'cache-control': 'no-store', ...headers });
  res.end(html);
}

interface Request { req: http.IncomingMessage; res: http.ServerResponse; url: URL; nonce: string }

export function lessonRoutes(dir: string, { feed, pages }: { feed: Feed; pages: Pick<Pages, 'terminal'> }) {
  /** 這一頁只認得內建老師；選的是自訂的時由內建的講，課程的紀錄不改。 */
  const headForTerminal = () => {
    const head = readLessonHead(dir);
    return { ...head, tutor: builtInTutor(head.tutor) };
  };

  const routes: Record<string, (r: Request) => void | Promise<void>> = {
    'GET /': ({ res, nonce }) => sendPage(res, pages.terminal(headForTerminal(), nonce)),
    [`GET ${FRAME_PATH}`]({ res }) {
      const { html, headers } = framed();
      sendPage(res, html, headers);
    },
    'GET /stream': ({ req, res }) => feed.connect(req, res),
    'GET /lesson': ({ res }) => send(res, 200, { head: headForTerminal(), blueprint: learnerBlueprint(dir) }),
    async 'POST /event'({ req, res }) {
      const { seq } = await postEvent(dir, await readJson(req));
      feed.poll();
      send(res, 200, { seq });
    },
    async 'POST /tutor'({ req, res }) {
      await postTutor(dir, await readJson(req));
      feed.poll();
      send(res, 200, {});
    },
    // 匯入的檔案：本文是檔案原始內容，原檔名與學習者打的那句話放在網址參數
    async 'POST /material/file'({ req, res, url: { searchParams: p } }) {
      const data = await readUpload(req, MATERIAL_MAX_BYTES);
      const given = ['name', 'text', 'forTurn', 'clientId'].flatMap((key) => (p.has(key) ? [[key, p.get(key)]] : []));
      const { seq, material } = await addMaterialFile(dir, { ...materialFileRequest.parse(Object.fromEntries(given)), data });
      feed.poll();
      send(res, 200, { seq, name: material.name });
    },
    async 'POST /material/url'({ req, res }) {
      const { url, text, forTurn, clientId } = mustFit(materialUrlRequest, await readJson(req));
      const { seq, material } = await addMaterialUrl(dir, { url, text, forTurn, clientId });
      feed.poll();
      send(res, 200, { seq, url: material.url });
    },
  };

  /** 只給畫好的圖，路徑不能跳出放插圖的資料夾。 */
  function sendPicture({ res, url }: Request): void {
    const name = decodeURIComponent(url.pathname.slice('/assets/'.length));
    const picture = feed.picture(name);
    if (!picture) return send(res, 404, { error: 'not found' });
    sendFile(res, pictureReply(picture));
  }

  function handle(r: Request): void | Promise<void> {
    const { method } = r.req;
    const { pathname } = r.url;
    const route = `${method} ${pathname}`;
    if (Object.hasOwn(routes, route)) return routes[route](r);
    const font = method === 'GET' ? fontReply(pathname) : null;
    if (font) return sendFile(r.res, font);
    if (method === 'GET' && pathname.startsWith('/assets/')) return sendPicture(r);
    send(r.res, 404, { error: 'not found' });
  }

  return async (req: http.IncomingMessage, res: http.ServerResponse): Promise<void> => {
    const refused = whyRefused(req);
    if (refused) return send(res, 403, { error: refused });
    const url = URL.parse(req.url ?? '', 'http://127.0.0.1');
    if (!url) return send(res, 400, { error: '網址不對' }); // 例如 //
    const nonce = newNonce();
    res.setHeader('content-security-policy', pageCsp({ origin: `http://${req.headers.host}`, script: `'nonce-${nonce}'` }));
    try {
      await handle({ req, res, url, nonce });
    } catch (e) {
      if (e instanceof LessonError) return send(res, e.status, { error: e.message });
      process.stderr.write(`${e instanceof Error ? e.stack : e}\n`);
      if (res.headersSent) res.end();
      else send(res, 500, { error: 'server error' });
    }
  };
}
