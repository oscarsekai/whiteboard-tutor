// 程式現在是哪一版。
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

export const project = path.resolve(import.meta.dirname, '..', '..');
/** 專案資料夾裡放成品的地方，不算在這一版的內容裡。 */
export const projectDist = path.join(project, 'web', 'dist');
const SOURCES = ['bin', 'server', 'shared', 'player', 'references', 'web', 'SKILL.md', 'package.json', 'package-lock.json'];

/** 這個檔或資料夾底下的全部檔案與內容，照名稱排。 */
async function contentsOf(file: string): Promise<[string, Buffer][]> {
  if (file === projectDist || path.basename(file).startsWith('.')) return [];
  if (!(await fs.stat(file)).isDirectory()) return [[file, await fs.readFile(file)]];
  const names = (await fs.readdir(file)).sort();
  return (await Promise.all(names.map((name) => contentsOf(path.join(file, name))))).flat();
}

/** 全部程式內容的摘要；改了任何一個檔就不一樣。幾百個檔同時讀：有防毒軟體時每開一個檔都要等，一個一個讀會讓 serve 慢一秒。 */
export async function sourceVersion(): Promise<string> {
  const hash = crypto.createHash('sha256');
  for (const [file, content] of (await Promise.all(SOURCES.map((s) => contentsOf(path.join(project, s))))).flat()) {
    hash.update(path.relative(project, file)).update('\0').update(content).update('\0');
  }
  return hash.digest('hex').slice(0, 16);
}
