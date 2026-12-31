// 送檔案：字型、插圖、互動圖的隔離框。這裡只決定內容與標頭，怎麼寫進回應由兩個入口各自做。
import fs from 'node:fs';
import { fontAt } from '../page/fonts.ts';
import { frameCsp, newNonce } from '../page/limits.ts';
import { framePage } from '../page/page.ts';

export interface Reply { headers: Record<string, string>; body: Uint8Array<ArrayBuffer> }

const DAY = 86_400;

/** 一個檔的內容。cache 是瀏覽器可以留多久。 */
export const fileReply = (file: string, type: string, cache: string): Reply =>
  ({ headers: { 'content-type': type, 'cache-control': cache }, body: new Uint8Array(fs.readFileSync(file)) });

/** 白板用的字型；這個網址不是字型時 null。 */
export function fontReply(pathname: string): Reply | null {
  const file = fontAt(pathname);
  return file ? fileReply(file, 'font/woff2', `max-age=${DAY}`) : null;
}
/** 畫好的插圖；重畫會換成另一張，不留在瀏覽器。 */
export const pictureReply = ({ file, mimeType }: { file: string; mimeType: string }): Reply => fileReply(file, mimeType, 'no-store');

/** 互動圖的隔離框：網頁與它自己的限制用同一個隨機值，每次都要新的。 */
export function framed(): { html: string; headers: Record<string, string> } {
  const nonce = newNonce();
  return { html: framePage(nonce), headers: { 'content-security-policy': frameCsp(nonce), 'cache-control': 'no-store' } };
}
