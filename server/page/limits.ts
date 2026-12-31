// 瀏覽器的內容限制（CSP）：老師寫的內容就算漏過清理，也不能執行、不能連外。
// 樣式放行行內寫法：播放器、KaTeX 與手繪圖都靠 style 屬性排版，而樣式不能執行程式，能連的地方也被其他幾條擋住。
import crypto from 'node:crypto';
import { FRAME_PATH } from '../../shared/board/interactive.ts';

/** 一次性的隨機值：帶著它的程式才能執行，老師寫內容時猜不到。每組一頁換一個。 */
export const newNonce = (): string => crypto.randomBytes(16).toString('hex');

const join = (rules: Record<string, string>): string =>
  Object.entries(rules).map(([name, value]) => `${name} ${value}`).join('; ');
const NOTHING = { 'default-src': "'none'", 'base-uri': "'none'", 'form-action': "'none'" };
/** 什麼都不能連，圖片與字型只能是 data:。 */
const sealed = (nonce: string) => ({
  ...NOTHING, 'script-src': `'nonce-${nonce}'`, 'style-src': "'unsafe-inline'", 'img-src': 'data:', 'font-src': 'data:', webrtc: "'block'",
});
/** 跟上面那套一起用，兩套都通過才算：帶 nonce 的程式也只能寫在頁面裡，不能從別的網址載入。 */
const INLINE_ONLY = join({ 'script-src': "'unsafe-inline'" });

/** 本機 server 給的網頁。origin 是這個 server 的網址，script 是可以執行的程式來源。 */
export const pageCsp = ({ origin, script }: { origin: string; script: string }): string => join({
  ...NOTHING, 'script-src': script, 'style-src': "'self' 'unsafe-inline'",
  'img-src': "'self' data:", 'font-src': "'self' data:", 'connect-src': "'self'",
  // 寫到完整位置：互動圖自己跳走時，外部網站和首頁的其他位置都打不開
  'frame-src': `${origin}${FRAME_PATH}`, 'frame-ancestors': "'none'",
});

/** 從終端機的網址進門的那一頁：只執行自己那一段程式，什麼都不連，也不能被嵌入。 */
export const enterCsp = (nonce: string): string =>
  join({ ...NOTHING, 'script-src': `'nonce-${nonce}'`, 'style-src': "'unsafe-inline'", 'frame-ancestors': "'none'" });

/** 單檔複習包：全部內嵌，什麼都不連。裡面的互動圖會繼承。一套一個 <meta>。 */
export const reviewCsp = (nonce: string): string[] => [join(sealed(nonce)), INLINE_ONLY];

/** 隔離框：sandbox 讓它直接被打開時也不算首頁的網頁，讀不到首頁的東西。 */
export const frameCsp = (nonce: string): string =>
  `${join({ sandbox: 'allow-scripts', 'frame-ancestors': "'self'", ...sealed(nonce) })}, ${INLINE_ONLY}`;
