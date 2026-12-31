// 白板用的字型：從安裝好的套件拿，不連字型網站。中文字型切成一百多個小檔，各管一段字。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { rangeCovers } from '../../shared/font-range.ts';

const modules = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'node_modules');
/** 白板頁的字型放在本機 server 的這個位置底下。 */
const FONT_PATH = '/fonts/';
const SHEETS = ['@fontsource/iansui/400.css', 'katex/dist/katex.min.css'];

let sheets: { css: string; files: Map<string, string> } | undefined;
/** 讀樣式檔：每個 @font-face 只留 woff2，檔案位置換成 {{檔名}}。files 是檔名對到的完整路徑。 */
function load(): { css: string; files: Map<string, string> } {
  if (sheets) return sheets;
  const files = new Map<string, string>();
  const css = SHEETS.map((sheet) => {
    const file = path.join(modules, sheet);
    return fs.readFileSync(file, 'utf8').replace(/src:\s*url\(([^)]+\.woff2)\)[^;}]*/g, (_, url: string) => {
      const name = path.basename(url);
      files.set(name, path.resolve(path.dirname(file), url));
      return `src:url({{${name}}}) format("woff2")`;
    });
  }).join('\n');
  return (sheets = { css, files });
}

/** 白板頁用：字型檔由同一個 server 提供，瀏覽器用到哪段字才拿哪個檔。 */
export const linkedFonts = (): string =>
  load().css.replace(/\{\{([^}]+)\}\}/g, (_, name: string) => `${FONT_PATH}${name}`);

/** 複習包用：整個檔案帶著走，只內嵌 text 裡用得到的那幾個檔。 */
export function embeddedFonts(text: string): string {
  const { css, files } = load();
  const used = [...new Set(text)].join('');
  return css.replace(/@font-face\s*\{[^}]*\{\{([^}]+)\}\}[^}]*\}/g, (face: string, name: string) => {
    const file = files.get(name);
    if (!file || !rangeCovers(/unicode-range:\s*([^;}]+)/i.exec(face)?.[1], used)) return '';
    return face.replace(`{{${name}}}`, `data:font/woff2;base64,${fs.readFileSync(file).toString('base64')}`);
  });
}

/** 網址對到的字型檔完整路徑；不是白板用的字型就沒有。 */
export const fontAt = (pathname: string): string | undefined =>
  (pathname.startsWith(FONT_PATH) ? load().files.get(pathname.slice(FONT_PATH.length)) : undefined);
