// 程式現在是哪一版，以及前端成品：每一版各放一個資料夾，正在跑的舊 server 不會拿到新的檔案。
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pidAlive } from '../library/store.mjs';

const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SOURCES = ['bin', 'server', 'shared', 'player', 'references', 'web', 'SKILL.md', 'package.json', 'package-lock.json'];
const distRoot = path.join(project, 'web', 'dist');
/** 留幾版舊的成品。 */
const KEEP = 3;

/** 全部程式內容的摘要；改了任何一個檔就不一樣。 */
export function sourceVersion(): string {
  const hash = crypto.createHash('sha256');
  const add = (file: string): void => {
    if (file === distRoot || path.basename(file).startsWith('.')) return;
    if (fs.statSync(file).isDirectory()) {
      for (const name of fs.readdirSync(file).sort()) add(path.join(file, name));
    } else hash.update(path.relative(project, file)).update('\0').update(fs.readFileSync(file)).update('\0');
  };
  for (const s of SOURCES) add(path.join(project, s));
  return hash.digest('hex').slice(0, 16);
}

/** 這一版的前端成品放在哪；還沒建置就先建置。 */
export async function builtWeb(version: string, onBuild: () => void = () => {}): Promise<string> {
  const dir = path.join(distRoot, version);
  if (fs.existsSync(dir)) return dir;
  onBuild();
  if (fs.existsSync(distRoot)) {
    // 之前建置到一半被關掉留下的；還在跑的是別的程序正在建置，不能刪
    for (const name of fs.readdirSync(distRoot)) {
      const pid = /^\.building-(\d+)$/.exec(name)?.[1];
      if (pid && !pidAlive(Number(pid))) fs.rmSync(path.join(distRoot, name), { recursive: true, force: true });
    }
  }
  const { build } = await import('vite');
  const tmp = path.join(distRoot, `.building-${process.pid}`);
  await build({ root: path.join(project, 'web'), configFile: path.join(project, 'web', 'vite.config.ts'), logLevel: 'warn', build: { outDir: tmp, emptyOutDir: true } });
  try {
    fs.renameSync(tmp, dir);
  } catch (e) {
    fs.rmSync(tmp, { recursive: true, force: true });
    if (!fs.existsSync(dir)) throw e; // 另一個程序剛好先建置好同一版，用它的
  }
  const old = fs.readdirSync(distRoot).filter((n) => !n.startsWith('.') && n !== version)
    .map((n) => ({ dir: path.join(distRoot, n), at: fs.statSync(path.join(distRoot, n)).mtimeMs })).sort((a, b) => b.at - a.at);
  for (const o of old.slice(KEEP)) fs.rmSync(o.dir, { recursive: true, force: true });
  return dir;
}
