// 收請求：從哪裡來的、內容多大、是不是 JSON。
import type http from 'node:http';
import { MATERIAL_TOO_BIG } from '../../shared/rules.ts';
import { LessonError } from '../library/errors.ts';

const BODY_MAX = 1_000_000;

/** 讀 JSON 本文；太大就中斷連線，不是合法的 JSON 時 undefined。 */
export function readJson(req: http.IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > BODY_MAX) {
        reject(new LessonError('請求太大', { status: 413 }));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        resolve(undefined);
      }
    });
    req.on('error', reject);
  });
}

/** 讀上傳的檔案。超過上限時把剩下的讀完丟掉再回 413，白板頁才收得到原因（中途斷線只會看到連線錯誤）。 */
export function readUpload(req: http.IncomingMessage, limit: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size <= limit) chunks.push(c);
    });
    req.on('end', () => (size > limit ? reject(new LessonError(MATERIAL_TOO_BIG, { status: 413 })) : resolve(Buffer.concat(chunks))));
    req.on('error', reject);
  });
}

/**
 * 這個請求為什麼不能收；可以收時 null。別的網站也能叫瀏覽器送請求到這台電腦，所以只認自己的網址：
 * Host 不對是網域名稱被改指到本機，Origin 不對是別的網頁送的。互動圖的隔離框什麼都不連，它的 Origin（null）不用放行。
 */
export function whyRefused(req: http.IncomingMessage): string | null {
  const { host, origin } = req.headers;
  const port = req.socket.localPort;
  if (!['localhost', '127.0.0.1', '[::1]'].some((name) => host === `${name}:${port}`)) return `請用 http://localhost:${port}/ 打開`;
  return origin === undefined || origin === `http://${host}` ? null : '不接受其他網站送來的請求';
}
