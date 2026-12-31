// 進門：只認自己的網址、cookie 與網頁權杖。要在其他路由之前接上。
import type { Context, Hono, MiddlewareHandler } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import { originProblem, WRONG_ORIGIN } from '../http/origin.ts';
import { enterCsp, newNonce, pageCsp } from '../page/limits.ts';
import { PAGE_TOKEN_HEADER } from '../../shared/page-token.ts';
import { inputs } from '../../shared/schemas/home-requests.ts';
import { bodyOf } from './body.ts';
import type { HomeKey } from './key.ts';
import { enterPage } from './note-page.ts';
import { Refusal } from './refusal.ts';

const COOKIE_DAYS = 400; // 瀏覽器允許的上限
const HOW_TO_OPEN = '在白板家教的資料夾裡執行 npm start，會自動用預設瀏覽器打開首頁。'
  + '如果你用的是別的瀏覽器，把終端機印出的網址貼過來。';

export function addEntry(app: Hono, { key, port }: { key: HomeKey; port: () => number }): void {
  const cookieOf = (c: Context): string | undefined => getCookie(c, key.cookieName);
  const hasCookie = (c: Context): boolean => key.cookieOk(cookieOf(c));

  app.use(async (c, next) => {
    c.header('referrer-policy', 'no-referrer');
    c.header('x-content-type-options', 'nosniff');
    const here = `127.0.0.1:${port()}`;
    c.header('content-security-policy', pageCsp({ origin: `http://${here}`, script: "'self'" }));
    const problem = originProblem({ host: c.req.header('host'), origin: c.req.header('origin') }, [here]);
    if (problem) throw new Refusal(403, problem, problem === 'wrong_host' ? `請用 http://${here} 打開` : WRONG_ORIGIN);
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
    const json = /^application\/json\b/i.test(c.req.header('content-type') ?? '');
    if (['POST', 'PUT', 'PATCH'].includes(c.req.method) && !json) throw new Refusal(415, 'wrong_type', '只接受 JSON');
    await next();
  });
  /** 再執行一次 npm start 的那個程序來要新的代碼；它讀得到鑰匙，但不把鑰匙送過來。 */
  app.post('/api/enter', async (c) => {
    if (!key.proofOk(port(), await bodyOf(c, inputs.enter))) throw new Refusal(401, 'no_entry', '鑰匙不對');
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
}
