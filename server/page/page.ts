// 組白板頁：共用模組＋播放器核心＋一個外掛，串成單一 <script>。
// 即時白板頁用即時外掛，複習包只打包核心和複習外掛。
import fs from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import path from 'node:path';
import { embeddedFonts, linkedFonts } from './fonts.ts';
import { reviewCsp } from './limits.ts';
import { escapeHtml, lessonLanguage } from '../../shared/rules.ts';

const skillDir = path.resolve(import.meta.dirname, '..', '..');
const read = (...p: string[]): string => fs.readFileSync(path.join(skillDir, ...p), 'utf8');
// 照依賴順序串接：graph.ts 用到 expr.ts 的 compileExpr、rules.ts 的 escapeHtml
const SHARED = [
  'rules.ts', 'board/plot/expr.ts', 'board/board.ts', 'board/plot/graph.ts', 'board/interactive.ts',
  'tutor-face.ts', 'font-range.ts',
];
// 播放器也照依賴順序：後面的用前面匯出的
const PLAYER = [
  'texts.js', 'dom.js', 'pen.js', 'interactive.js', 'layout.js', 'view.js', 'ask.js',
  'ink.js', 'playback.js', 'dock.js', 'bars.js', 'core.js',
];

/** 拿掉型別，其他文字不動。Node 24 把這個功能標成實驗中，會在終端機印一次提醒；那不是學習者要處理的，不印。 */
function withoutTypes(source: string): string {
  const { emitWarning } = process;
  process.emitWarning = () => {};
  try {
    return stripTypeScriptTypes(source);
  } finally {
    process.emitWarning = emitWarning;
  }
}

/** 把一個 ES module 轉成瀏覽器裡的一段 const：拿掉 import 與 export，只露出匯出的名字。 */
function inlineModule(source: string): string {
  const names = [...source.matchAll(/^export\s+(?:async\s+)?(?:function\*?|const|let|class)\s+([A-Za-z_$][\w$]*)/gm)].map((m) => m[1]);
  const body = source.replace(/^import .*;\s*$/gm, '').replace(/^export\s+/gm, '');
  return `const { ${names.join(', ')} } = (() => {\n${body}\nreturn { ${names.join(', ')} };\n})();\n`;
}

/** 內嵌 JSON：`<` 一律寫成 \u003c，課程內容不會提早結束 <script>。 */
export const embedJson = (data: unknown): string => JSON.stringify(data)
  .replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

const playerSource = (): string =>
  [...SHARED.map((f) => withoutTypes(read('shared', f))), ...PLAYER.map((f) => read('player', f))].map(inlineModule).join('\n');

/** 播放器做成一個 ES module 的原始碼，只匯出 createPlayer；首頁的前端用它打包。 */
export const playerModule = (): string => `${playerSource()}\nexport { createPlayer };\n`;

// `<!--`、`<script`、`</script` 會讓 HTML 解析器提早結束或錯判 <script>；改成 JS 字串與 regex 裡等義的 \x3C
const inlineScript = (source: string, nonce: string): string =>
  `<script nonce="${nonce}">\n${source.replace(/<(\/?script|!--)/gi, '\\x3C$1')}\n</script>`;
const library = (...p: string[]): string => read('node_modules', ...p).replace(/\n\/\/# sourceMappingURL=.*\s*$/, '');

export interface PageParts { mode: 'live' | 'review'; data: { head?: { title?: string; language?: unknown } }; nonce: string }

/**
 * 組一頁，回傳 HTML。mode 是 live 或 review；data.head 給分頁標題，review 時整份 data 內嵌進頁面。
 * nonce 是每次組頁都要換新的隨機值：帶著它的程式才能執行，老師寫的內容猜不到。live 的限制由 server 用 header 送。
 */
export function buildPage({ mode, data, nonce }: PageParts): string {
  const review = mode === 'review';
  const script = `(() => {\n'use strict';\n${playerSource()}\n${read('player', review ? 'review.js' : 'live.js')}\n})();`;
  const title = data.head?.title ?? '白板課';
  const fonts = review ? embeddedFonts(script + JSON.stringify(data)) : linkedFonts();
  const styles = [fonts, read('player', 'player.css'), read('player', 'page.css')];
  // KaTeX 排數學式；svg2roughjs（MIT）把結構圖畫成手繪風
  const libraries = [library('katex', 'dist', 'katex.min.js'), library('svg2roughjs', 'dist', 'svg2roughjs.umd.min.js')];
  const parts: Record<string, string> = {
    TITLE: escapeHtml(title),
    LANGUAGE: lessonLanguage(data.head),
    MODE: mode,
    LIMITS: review ? reviewCsp(nonce).map((csp) => `<meta http-equiv="Content-Security-Policy" content="${csp}">`).join('\n') : '',
    CSS: styles.join('\n'),
    LIBRARIES: libraries.map((s) => inlineScript(s, nonce)).join('\n'),
    DATA: review ? `<script type="application/json" id="wb-data">${embedJson(data)}</script>` : '',
    SCRIPT: inlineScript(script, nonce),
  };
  return read('player', 'page.html').replace(/\{\{([A-Z]+)\}\}/g, (_, name: string) => parts[name]);
}

/** 隔離框的網頁：本身是空的，等外層把互動圖整份交進來再寫上去。它自己的限制由 server 用 header 送（frameCsp），兩邊用同一個 nonce。 */
export const framePage = (nonce: string): string => read('player', 'frame.html').replace('{{NONCE}}', nonce);
