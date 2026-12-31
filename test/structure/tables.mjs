// 誰可以引用誰、可以用哪些套件。改這裡等於改架構決定，先看 docs/adr/0002-folders-and-seams.md。
import { isBuiltin } from 'node:module';

const SERVER = ['files', 'library', 'page', 'review', 'teacher', 'classroom', 'http', 'home', 'terminal'].map((d) => `server/${d}`);
const without = (...names) => SERVER.filter((d) => !names.includes(d));

/** 每一塊可以引用哪幾塊；引用自己不必寫。 */
export const MAY_IMPORT = {
  shared: [],
  player: ['shared'],
  'server/files': ['shared'],
  'server/library': ['server/files', 'shared'],
  'server/page': ['server/files', 'shared'],
  'server/review': ['server/library', 'server/page', 'server/files', 'shared'],
  'server/teacher': ['server/files', 'shared'],
  'server/classroom': ['server/library', 'server/teacher', 'server/review', 'server/files', 'shared'],
  'server/http': ['server/page'],
  'server/home': [...without('server/terminal'), 'shared'],
  'server/terminal': [...without('server/home', 'server/teacher'), 'shared'],
  web: ['shared', 'player'],
  bin: SERVER,
};

/** 一個檔屬於哪一塊；不在表裡的回傳它的資料夾，之後會被當成違規；不受管的（test、文件）是 null。 */
export function areaOf(file) {
  const [top, second] = file.split('/');
  if (top === 'server') return file.split('/').length > 2 ? `server/${second}` : 'server';
  if (top === 'lib') return 'lib'; // 後端以前的位置；放回來要擋下
  return ['shared', 'player', 'web', 'bin'].includes(top) ? top : null;
}

/** 一種一個資料夾的地方。同一組的 player 與 shared 兩邊，資料夾名稱就是種類。 */
const KINDS = [
  { name: '圖', dirs: ['player/figures', 'shared/board/figures'] },
  { name: 'AI', dirs: ['server/teacher/sources'] },
];
/** { name, dir, kind }：kind 是哪一種；放在上一層或 common 的是 null。不在這些資料夾裡就 undefined。 */
export function kindOf(file) {
  for (const { name, dirs } of KINDS) {
    const dir = dirs.find((d) => file.startsWith(`${d}/`));
    if (!dir) continue;
    const rest = file.slice(dir.length + 1).split('/');
    return { name, dir, kind: rest.length > 1 && rest[0] !== 'common' ? rest[0] : null, isTable: /^index\.\w+$/.test(rest.join('/')) };
  }
  return undefined;
}

const AI_SDK = /^(@ai-sdk|@openrouter|@anthropic-ai|@openai)\/|^openai$|^@google\/(genai|generative-ai)$/;
const FRONTEND = /^(react|react-dom|@tanstack\/.*|@vitejs\/.*)$/;
const WEB = ['react', 'react-dom', '@tanstack/react-query', '@tanstack/react-router'];
/** 套件表的例外：首頁的範本用 <link> 直接拿白板的字型與數學式的樣式。 */
const LINKED = { 'web/index.html': ['@fontsource/iansui', 'katex'] };
const packageName = (to) => to.split('/').slice(0, to.startsWith('@') ? 2 : 1).join('/');

/** 這個檔用這個套件（或 Node 內建模組）哪裡不對；可以用就 null。installed 是 package.json 寫的套件。 */
export function packageProblem(file, to, installed) {
  const area = areaOf(file);
  const node = isBuiltin(to);
  const name = packageName(to);
  const sdk = AI_SDK.test(name) || name === 'ai';
  if (area === 'shared') return file.startsWith('shared/schemas/') && name === 'zod' ? null : 'shared 不能用套件與 Node 的功能';
  if (area === 'player') return ['katex', 'svg2roughjs'].includes(name) ? null : 'player 只能用 katex 與 svg2roughjs';
  if (area === 'web') {
    if (WEB.includes(name) || LINKED[file]?.includes(name)) return null;
    const config = file === 'web/vite.config.ts' && (node || name === 'vite' || name === '@vitejs/plugin-react');
    return config ? null : 'web 只能用 React 與 TanStack 的查詢、路由';
  }
  if (file.startsWith('server/teacher/sources/')) {
    if (/^(node:)?child_process$/.test(to)) return '一家 AI 只宣告，不能自己啟動程式';
    if (node) return null;
    if (!sdk) return '一家 AI 只能用 Node 內建模組與它的 SDK';
    return /adapter/.test(file.split('/').pop()) ? null : 'AI 的 SDK 只能在檔名含 adapter 的檔用';
  }
  if (node) return null;
  if (AI_SDK.test(name)) return 'AI 的 SDK 只能在 server/teacher/sources 的 adapter 檔用';
  if (name === 'ai' && area !== 'server/teacher') return 'ai 套件只能在 server/teacher 用';
  if (FRONTEND.test(name)) return '後端不能用前端套件';
  return installed.includes(name) ? null : 'package.json 沒有這個套件';
}
