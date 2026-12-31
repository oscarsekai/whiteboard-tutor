// 程式現在是哪一版。
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const project = path.resolve(import.meta.dirname, '..', '..');
/** 專案資料夾裡放成品的地方，不算在這一版的內容裡。 */
export const projectDist = path.join(project, 'web', 'dist');
const SOURCES = ['bin', 'server', 'shared', 'player', 'references', 'web', 'SKILL.md', 'package.json', 'package-lock.json'];

/** 全部程式內容的摘要；改了任何一個檔就不一樣。 */
export function sourceVersion(): string {
  const hash = crypto.createHash('sha256');
  const add = (file: string): void => {
    if (file === projectDist || path.basename(file).startsWith('.')) return;
    if (fs.statSync(file).isDirectory()) {
      for (const name of fs.readdirSync(file).sort()) add(path.join(file, name));
    } else hash.update(path.relative(project, file)).update('\0').update(fs.readFileSync(file)).update('\0');
  };
  for (const s of SOURCES) add(path.join(project, s));
  return hash.digest('hex').slice(0, 16);
}
