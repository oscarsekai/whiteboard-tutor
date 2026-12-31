// 互動圖的 html：長度、禁用的標籤、每段程式的語法。只有純函式：沒有副作用、不丟錯。
import type { SyntaxProblem } from '../figure.ts';

/** 最多幾個字元。 */
const HTML_MAX = 20_000;
const FORBIDDEN_TAGS = ['iframe', 'object', 'embed', 'link', 'meta', 'base', 'form'];

/**
 * 照瀏覽器的讀法把 HTML 切成一塊一塊，只有 <script> 那種有擷取組（屬性、內容、結尾）。
 * 依序是：註解（<!--> 與 <!---> 是空註解）、內容不當標籤看的元素、script、其他標籤。
 * 註解裡的 script 不會執行，不檢查；樣式和屬性值裡的 <!-- 不是註解。
 */
const HTML_PIECES = new RegExp([
  String.raw`<!--(?:-?>|[\s\S]*?(?:--!?>|$))`,
  String.raw`<(?:style|textarea|title)(?![\w-])[^>]*>[\s\S]*?(?:</(?:style|textarea|title)\s*>|$)`,
  String.raw`<script(?![\w-])((?:[^>"']|"[^"]*"|'[^']*')*)>([\s\S]*?)(</script(?![\w-])[^>]*>|$)`,
  String.raw`</?[a-z](?:[^>"']|"[^"]*"|'[^']*')*>`,
].join('|'), 'gi');

/** html 哪裡不合格。 */
export function htmlProblems(html: string, syntaxProblem: SyntaxProblem): string[] {
  const p: string[] = [];
  const size = Array.from(html).length;
  if (size > HTML_MAX) p.push(`html 最多 ${HTML_MAX} 個字元（${size} 個）`);
  for (const tag of FORBIDDEN_TAGS) {
    // 標籤名後面接空白、/、>；接引號或 \ 是程式裡拼接的字串。1<base) 這種比較式不算
    if (new RegExp(`</?${tag}(?=[\\s/>'"\`\\\\]|$)`, 'i').test(html)) {
      p.push(`html 不可以出現 <${tag}> 標籤，寫在程式的字串或註解裡也不行（如果是比較大小，< 後面加一個空格）`);
    }
  }
  let n = 0;
  for (const m of html.matchAll(HTML_PIECES)) {
    if (m[1] === undefined) continue;
    n += 1;
    if (m[1].trim()) p.push(`html 的第 ${n} 段 <script> 不可以帶任何屬性`);
    if (!m[3]) p.push(`html 的第 ${n} 段 <script> 沒有用 </script> 結束`);
    const problem = syntaxProblem(m[2]);
    if (problem) p.push(`html 的第 ${n} 段 <script> 有語法錯誤：${problem}`);
  }
  for (const fn of ['board.report', 'board.onSet']) if (!html.includes(fn)) p.push(`html 裡要用到 ${fn}`);
  return p;
}
