// 互動圖送出時的檢查。只有純函式：沒有副作用、不丟錯。
import { nonEmpty } from '../rules.ts';
import { INTERACTIVE } from './interactive.ts';

/** 只檢查一段程式的語法，不執行；合格回傳 null。要用 Node 的功能，所以由外面傳進來。 */
export type SyntaxProblem = (code: string) => string | null;
type Fields = Record<string, unknown>;

const FORBIDDEN_TAGS = ['iframe', 'object', 'embed', 'link', 'meta', 'base', 'form'];
const PLACEHOLDER_FIELDS = ['do', 'as', 'soon', 'id', 'board', 'title', 'caption'];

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

function htmlProblems(html: string, syntaxProblem: SyntaxProblem): string[] {
  const p: string[] = [];
  const size = Array.from(html).length;
  if (size > INTERACTIVE.htmlMax) p.push(`html 最多 ${INTERACTIVE.htmlMax} 個字元（${size} 個）`);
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

const captionProblems = (c: Fields): string[] => (nonEmpty(c.caption) ? [] : ['play 要帶 caption（一句話說這張圖在調什麼）']);

/** 完整的互動圖自己的欄位；svg 與 walk 跟其他圖共用檢查，由 show.ts 接著看。 */
export function interactiveProblems(c: Fields, syntaxProblem: SyntaxProblem): string[] {
  const p = captionProblems(c);
  const [min, max] = INTERACTIVE.height;
  if (typeof c.height !== 'number' || !Number.isInteger(c.height) || c.height < min || c.height > max) {
    p.push(`height 要是 ${min} 到 ${max} 的整數，收到 ${JSON.stringify(c.height)}`);
  }
  if (nonEmpty(c.html)) p.push(...htmlProblems(c.html, syntaxProblem));
  else p.push('play 要帶 html（互動圖的內容）');
  return p;
}

/** 占位：prev 是同一個 id 之前的狀態。 */
export function placeholderProblems(c: Fields, { part, prev }: { part: boolean; prev: object | undefined }): string[] {
  if (c.soon !== true || c.as !== 'play') return ['soon 只能是 true，而且只能用在 as 是 play 的圖'];
  const p = captionProblems(c);
  if (!part) p.push('占位（soon）只能放在前段（turn --part）');
  const extra = Object.keys(c).filter((k) => !PLACEHOLDER_FIELDS.includes(k));
  if (extra.length) p.push(`占位不能帶 ${extra.join('、')}，後段再用同一個 id 送完整的圖`);
  if (prev) p.push(`id ${c.id} 已經出現過，占位只能用沒出現過的 id；改寫已經有的圖不用送占位`);
  return p;
}
