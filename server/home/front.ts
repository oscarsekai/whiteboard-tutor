// 前端成品與互動圖的隔離框。要在最後接上：前端自己的網址都給同一頁。
import fs from 'node:fs';
import path from 'node:path';
import type { Hono } from 'hono';
import { fileReply, framed } from '../http/files.ts';
import { preferredLanguage } from '../library/preferences.ts';
import { FRAME_PATH } from '../../shared/board/interactive.ts';

const TYPES: Record<string, string> = {
  html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8',
  woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf', svg: 'image/svg+xml', png: 'image/png',
};

/** 成品資料夾裡的每個檔：網址對到位置。啟動時列好，之後不會送出別的檔。 */
function filesIn(webDir: string): Map<string, string> {
  const names = fs.readdirSync(webDir, { recursive: true, encoding: 'utf8' });
  return new Map(names.filter((f) => fs.statSync(path.join(webDir, f)).isFile())
    .map((f) => [`/${f.split(path.sep).join('/')}`, path.join(webDir, f)]));
}

export function addFront(app: Hono, webDir: string): void {
  const web = filesIn(webDir);
  app.get(FRAME_PATH, (c) => {
    const { html, headers } = framed();
    return c.html(html, 200, headers);
  });
  app.get('*', (c) => {
    if (c.req.path.startsWith('/api/')) return c.notFound();
    const asked = web.get(c.req.path);
    if (!asked && path.extname(c.req.path)) return c.notFound();
    // 前端自己的網址都給同一頁，由它決定畫什麼
    const file = asked ?? path.join(webDir, 'index.html');
    const { body, headers } = fileReply(file, TYPES[path.extname(file).slice(1)] ?? 'application/octet-stream',
      c.req.path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache');
    const language = preferredLanguage();
    if (asked || !language) return c.body(body, 200, headers);
    // 選過的語言寫在頁面上：網頁第一次畫就是對的，不用等 API
    const html = new TextDecoder().decode(body).replace(/<html lang="[^"]*"/, `<html lang="${language}" data-language="${language}"`);
    return c.body(html, 200, headers);
  });
}
