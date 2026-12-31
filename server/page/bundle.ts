// 用 Vite 打包三個網頁：首頁、終端機白板頁、複習包。設定檔在 web/，這裡只把位置交給 Vite。
import path from 'node:path';
import type { InlineConfig, LogLevel, Plugin } from 'vite';
import { project } from './source.ts';

const web = path.join(project, 'web');
/** 整頁都是白板的兩種網頁；名稱也是成品的檔名。 */
const BOARD_PAGES = ['terminal', 'review'] as const;
export type BoardPage = (typeof BOARD_PAGES)[number];

/** 一版的成品裡各放在哪個資料夾。 */
export const HOME_DIR = 'home';
export const BOARD_DIR = 'board';

/** `x.ts?script`：把那個檔單獨打包成一段立刻執行的程式，以文字放進來。隔離框裡的程式用它，才不會用到框外的東西。 */
function scriptText(): Plugin {
  const SUFFIX = '?script';
  /** 三個網頁共用同一次的結果。 */
  const done = new Map<string, Promise<string>>();
  async function bundle(file: string): Promise<string> {
    const { build } = await import('vite');
    const result = await build({
      configFile: false, root: web, logLevel: 'silent',
      build: { write: false, rolldownOptions: { input: file, output: { format: 'iife', strict: true } } },
    });
    const [output] = [result].flat();
    if (!('output' in output)) throw new Error(`沒有打包出 ${file}`);
    return output.output[0].code;
  }
  return {
    name: 'script-text',
    async load(id) {
      if (!id.endsWith(SUFFIX)) return null;
      const file = id.slice(0, -SUFFIX.length);
      this.addWatchFile(file);
      if (!done.has(file)) done.set(file, bundle(file));
      return `export default ${JSON.stringify(await done.get(file))};`;
    },
  };
}

/** 記下自己的程式裡有哪些字，複習包照這些帶字型。套件裡的符號表不算：那些字畫面上用不到，算進去會多帶十幾個字型檔。 */
const ownLetters = (page: BoardPage): Plugin => ({
  name: 'own-letters',
  generateBundle(_, output) {
    const modules = Object.values(output).flatMap((o) => (o.type === 'chunk' ? Object.entries(o.modules) : []));
    const code = modules.filter(([id]) => !id.includes('node_modules')).map(([, m]) => m.code ?? '').join('');
    this.emitFile({ type: 'asset', fileName: `${page}.txt`, source: [...new Set(code)].sort().join('') });
  },
});

/** 白板頁的程式要直接寫在 HTML 裡：每一頁各打包成一個不引用別人的檔。 */
const boardOutput = (page: BoardPage): InlineConfig['build'] => ({
  emptyOutDir: false, modulePreload: false, cssCodeSplit: false,
  rolldownOptions: {
    input: path.join(web, 'src', 'boards', page, 'index.ts'),
    output: { format: 'iife', strict: true, codeSplitting: false, entryFileNames: `${page}.js`, assetFileNames: `${page}[extname]` },
  },
});

/** 三個網頁都打包進 outDir。錯誤：打包不成就丟出。副作用：寫檔。 */
export async function bundleInto(outDir: string, logLevel: LogLevel): Promise<void> {
  const { build } = await import('vite');
  const plugins = [scriptText()];
  const run = (dir: string, options: InlineConfig['build'], more: Plugin[] = []) => build({
    root: web, configFile: path.join(web, 'vite.config.ts'), configLoader: 'native', logLevel, plugins: [...plugins, ...more],
    build: { ...options, outDir: path.join(outDir, dir) },
  });
  await run(HOME_DIR, { emptyOutDir: true });
  for (const page of BOARD_PAGES) await run(BOARD_DIR, boardOutput(page), [ownLetters(page)]);
}
