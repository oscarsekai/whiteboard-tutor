// 一個路徑真正指到哪裡。比較位置、決定開放什麼都用這裡的結果，不用使用者或老師寫的路徑。
import fs from 'node:fs';
import path from 'node:path';

/** macOS 上同一批使用者檔案的另一個路徑。 */
export const MAC_DATA = '/System/Volumes/Data';

export const inside = (child: string, parent: string): boolean =>
  child === parent || child.startsWith(parent.endsWith(path.sep) ? parent : parent + path.sep);

/** 真正的位置：解析符號連結，大小寫照磁碟上的，同一個檔案只有一種寫法。不存在時丟錯。 */
export function realPlace(p: string): string {
  const real = fs.realpathSync.native(p);
  return process.platform === 'darwin' && inside(real, MAC_DATA) ? real.slice(MAC_DATA.length) || path.sep : real;
}
