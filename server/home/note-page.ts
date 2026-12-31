// 還沒進首頁就看得到的那幾頁：進門、打不開的說明。
import type { Context } from 'hono';
import { preferredLanguage } from '../library/preferences.ts';
import type { ApiProblem, Language } from '../../shared/lesson.ts';
import { PAGE_TOKEN_KEY } from '../../shared/page-token.ts';

/** 照代碼對英文；中文就是錯誤本身的說明。 */
const ENGLISH: Record<string, string> = {
  no_entry: 'Run npm start in the Whiteboard Tutor folder. The home page opens in your default browser. '
    + 'If you use another browser, paste the address printed in the terminal.',
  wrong_host: 'Open the address printed in the terminal.',
  wrong_origin: 'Requests from other sites are not accepted.',
  not_found: 'There is nothing here.',
  broken_file: 'A saved file could not be read. The terminal running npm start shows which one.',
  no_review: 'This lesson isn’t finished yet, so there is no review file.',
  unsupported_format: 'This version can’t open this lesson.',
};
const ENGLISH_DEFAULT = 'Something went wrong. Please try again.';
const USED_LINK = 'This link has already been used. ';

const STYLE = [
  'body{margin:0;min-height:100vh;display:grid;place-content:center;gap:8px;padding:24px;text-align:center;',
  "font:18px/1.6 -apple-system,BlinkMacSystemFont,'PingFang TC','Noto Sans TC',sans-serif;color:#2a3140;background:#fbf8f0}",
  'h1{margin:0;font-size:26px}p{margin:0}',
].join('');
const HEAD = '<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">';

const notePage = (language: Language, title: string, text: string): string => {
  const name = language === 'en' ? 'Whiteboard Tutor' : '白板家教';
  return `<!DOCTYPE html><html lang="${language}"><head>${HEAD}<title>${name}</title>
<style>${STYLE}</style></head><body><h1>${title}</h1><p>${text}</p></body></html>`;
};

const NO_STORAGE = '請在瀏覽器設定允許這個網址存資料，再執行一次 npm start。</p>'
  + '<p lang="en">Allow this address to store data in your browser settings, then run npm start again.';
/** 進門那一頁：把權杖存進 localStorage 就轉到首頁；瀏覽器不給存時才看得到說明。token、nonce 都只有十六進位字。 */
export function enterPage(token: string, nonce: string): string {
  const keep = `localStorage.setItem("${PAGE_TOKEN_KEY}", "${token}"); location.replace("/");`;
  return notePage('zh-Hant', '瀏覽器不給存資料', NO_STORAGE)
    .replace('</head><body>', '<style>body[hidden]{display:none}</style></head><body hidden>')
    .replace('</body>', `<script nonce="${nonce}">try { ${keep} } catch { document.body.hidden = false; }</script></body>`);
}

/** 用哪種語言：選過的照選的，沒有就照瀏覽器排第一的語言；瀏覽器沒說是中文。 */
const pageLanguage = (c: Context): Language =>
  preferredLanguage() ?? (/^\s*(?!zh\b)[a-z]/i.test(c.req.header('accept-language') ?? '') ? 'en' : 'zh-Hant');

/** 打不開的說明；needsEntry 是還沒從終端機進門。 */
export function refusedPage(c: Context, needsEntry: boolean, { code, message }: ApiProblem['error']): string {
  if (pageLanguage(c) !== 'en') return notePage('zh-Hant', needsEntry ? '要從終端機打開' : '打不開這一頁', message);
  const used = code === 'no_entry' && c.req.path === '/enter' ? USED_LINK : '';
  return notePage('en', needsEntry ? 'Open it from the terminal' : 'This page can’t be opened', used + (ENGLISH[code] ?? ENGLISH_DEFAULT));
}
