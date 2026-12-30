// 終端機上課時匯入的原檔，存在課程資料夾裡。
import fs from 'node:fs';
import path from 'node:path';
import { baseName, fileExt } from '../../shared/rules.ts';
import { isErrno } from '../files/index.ts';
import { LessonError } from './errors.ts';
import { FILES } from './names.ts';

const NAME_MAX = 80;

/** 存檔用的檔名：只留原檔名最後一段，路徑符號與特殊字元換成 -，不以點開頭。 */
function cleanFileName(name: string): string {
  const base = baseName(name).normalize('NFC');
  const ext = fileExt(base);
  const stem = (ext ? base.slice(0, -(ext.length + 1)) : base)
    .replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/-+/g, '-').replace(/^-+|-+$/g, '');
  const short = Array.from(stem).slice(0, NAME_MAX).join('') || 'file';
  return ext ? `${short}.${ext}` : short;
}

/** 存成 <流水號>-<清理過的檔名>，不會跳出放教材的資料夾。回傳完整路徑。要在終端機寫入裡呼叫。 */
export function saveOriginal(dir: string, name: string, data: Uint8Array): string {
  const folder = path.join(dir, FILES.materialsDir);
  fs.mkdirSync(folder, { recursive: true });
  const clean = cleanFileName(name);
  const taken = fs.readdirSync(folder).map((f) => Number(/^(\d+)-/.exec(f)?.[1] ?? 0));
  // 流水號接在現有最大的後面；同時有人寫入時 wx 失敗就往下一號
  for (let n = Math.max(0, ...taken) + 1; ; n++) {
    const file = path.join(folder, `${String(n).padStart(3, '0')}-${clean}`);
    if (path.dirname(file) !== folder) throw new LessonError('檔名不合法', { status: 400 });
    try {
      fs.writeFileSync(file, data, { flag: 'wx' });
      return file;
    } catch (e) {
      if (!isErrno(e, 'EEXIST')) throw e;
    }
  }
}

/** 匯入時存下的那一份；at 是紀錄裡寫的位置，只取檔名，寫別的路徑也不跟過去。 */
export const originalFile = (dir: string, at: string): string => path.join(dir, FILES.materialsDir, path.basename(at));
