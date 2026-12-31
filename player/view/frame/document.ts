// 隔離框裡的整份網頁，以及交給它的字型。
import { rangeCovers } from '../../../shared/font-range.ts';
import type { Language } from '../../../shared/lesson.ts';
import { escapeHtml } from '../../../shared/rules.ts';
import css from './frame.css?raw';
import runtime from './runtime.ts?script';

/**
 * 整份網頁切成兩段，中間要接上 nonce：白板頁由 /frame 接上它自己的，複習包接上這一頁的。
 * html 是老師寫的內容，token 是跟白板頁互相認得的識別碼。
 */
export function frameDocument({ html, token, language }: { html: string; token: string; language: Language }): string[] {
  // 屬性裡有 <script 的標籤，瀏覽器不認它的 nonce：`<` 寫成 JSON 的跳脫碼
  const setup = escapeHtml(JSON.stringify({ token, html }).replace(/</g, '\\u003c'));
  return [
    `<!DOCTYPE html><html lang="${language}"><head><meta charset="utf-8"><style>${css}</style></head>`
      + `<body><script data-setup="${setup}" nonce="`,
    `">${runtime}</script></body></html>`,
  ];
}

const readAsData = (blob: Blob): Promise<string> => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.addEventListener('load', () => resolve(String(reader.result)));
  reader.addEventListener('error', () => reject(reader.error));
  reader.readAsDataURL(blob);
});

/** 這段字型規則用的檔，讀成 data:。 */
async function fontData(rule: CSSFontFaceRule, base: string): Promise<string> {
  const url = /url\(["']?([^"')]+)/.exec(rule.style.getPropertyValue('src'))?.[1] ?? '';
  if (url.startsWith('data:')) return url;
  const res = await fetch(new URL(url, base));
  if (!res.ok) throw new Error(`拿不到字型 ${url}：${res.status}`);
  return readAsData(await res.blob());
}

/** 隔離框連不了外，手寫字型由外層讀好交給它：只挑 text 用得到的那幾個檔，回傳一段 CSS。 */
export async function frameFonts(text: string): Promise<string> {
  const used = [...new Set(text)].join('');
  const faces = [...document.styleSheets].flatMap((sheet) => [...sheet.cssRules].flatMap((rule) => (
    rule instanceof CSSFontFaceRule && /Iansui/.test(rule.style.getPropertyValue('font-family'))
      && rangeCovers(rule.style.getPropertyValue('unicode-range'), used) ? [{ rule, base: sheet.href ?? document.baseURI }] : [])));
  const css = await Promise.all(faces.map(async ({ rule, base }) => {
    const get = (name: string): string => rule.style.getPropertyValue(name);
    const data = await fontData(rule, base);
    const range = get('unicode-range');
    return `@font-face{font-family:${get('font-family')};font-weight:${get('font-weight') || 400};font-display:swap;`
      + `src:url(${data}) format("woff2")${range ? `;unicode-range:${range}` : ''}}`;
  }));
  return css.join('\n');
}
