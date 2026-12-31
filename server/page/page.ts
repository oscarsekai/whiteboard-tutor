// 把打包好的白板頁與複習包組成 HTML：程式、樣式、資料全部寫在同一份裡。
import fs from 'node:fs';
import path from 'node:path';
import type { BoardPage } from './bundle.ts';
import { embeddedFonts, linkedFonts } from './fonts.ts';
import { reviewCsp } from './limits.ts';
import { escapeHtml, lessonLanguage } from '../../shared/rules.ts';

// 跟成品一樣，一開始就讀進來：之後程式更新了，也不會新舊混在一起
const template = (name: string): string => fs.readFileSync(path.join(import.meta.dirname, name), 'utf8');
const PAGE = template('page.html');
const FRAME = template('frame.html');

/** 內嵌 JSON：`<` 一律寫成 \u003c，課程內容不會提早結束 <script>。 */
export const embedJson = (data: unknown): string => JSON.stringify(data)
  .replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

// `<!--`、`<script`、`</script` 會讓 HTML 解析器提早結束或錯判 <script>；改成 JS 字串與 regex 裡等義的 \x3C
const inlineScript = (source: string, nonce: string): string =>
  `<script nonce="${nonce}">\n${source.replace(/<(\/?script|!--)/gi, '\\x3C$1')}\n</script>`;

type Head = { title?: string; language?: unknown } | undefined;
interface Parts { mode: 'live' | 'review'; head: Head; limits?: string; styles: string[]; data?: string; script: string }

const compose = ({ mode, head, limits = '', styles, data = '', script }: Parts): string => {
  const parts: Record<string, string> = {
    TITLE: escapeHtml(head?.title ?? '白板課'), LANGUAGE: lessonLanguage(head), MODE: mode,
    LIMITS: limits, CSS: styles.join('\n'), DATA: data, SCRIPT: script,
  };
  return PAGE.replace(/\{\{([A-Z]+)\}\}/g, (_, name: string) => parts[name]);
};

/**
 * 讀進打包好的白板頁與複習包（builtPages 給的 board），回傳組網頁的函式；之後那個資料夾被清掉也照樣組得出來。
 * nonce 是每次組頁都要換新的隨機值：帶著它的程式才能執行，老師寫的內容猜不到。錯誤：成品讀不到就丟出。
 */
export function openPages(dir: string) {
  const read = (name: BoardPage, type: 'js' | 'css' | 'txt'): string => fs.readFileSync(path.join(dir, `${name}.${type}`), 'utf8');
  const both = (name: BoardPage) => ({ js: read(name, 'js'), css: read(name, 'css') });
  const [terminal, review] = [both('terminal'), both('review')];
  const letters = read('review', 'txt');
  return {
    /** 終端機白板頁。內容限制由 server 用 header 送。 */
    terminal: (head: Head, nonce: string): string =>
      compose({ mode: 'live', head, styles: [linkedFonts(), terminal.css], script: inlineScript(terminal.js, nonce) }),
    /** 複習包：整份 data 內嵌進頁面，只帶用得到的字型，內容限制寫在頁面裡。 */
    review: (data: { head: Head }, nonce: string): string => compose({
      mode: 'review', head: data.head,
      limits: reviewCsp(nonce).map((csp) => `<meta http-equiv="Content-Security-Policy" content="${csp}">`).join('\n'),
      styles: [embeddedFonts(letters + JSON.stringify(data)), review.css],
      data: `<script type="application/json" id="wb-data">${embedJson(data)}</script>`,
      script: inlineScript(review.js, nonce),
    }),
  };
}
export type Pages = ReturnType<typeof openPages>;

/** 隔離框的網頁：本身是空的，等外層把互動圖整份交進來再寫上去。它自己的限制由 server 用 header 送（frameCsp），兩邊用同一個 nonce。 */
export const framePage = (nonce: string): string => FRAME.replace('{{NONCE}}', nonce);
