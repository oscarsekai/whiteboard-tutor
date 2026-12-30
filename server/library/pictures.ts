// 課程資料夾裡的插圖：狀態與圖檔。
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { savedPicture, type SavedPicture } from '../../shared/schemas/pictures.ts';
import { fits, readSaved, writeFileAtomic } from '../files/index.ts';
import { FILES } from './names.ts';

export type Pictures = Record<string, SavedPicture>;

/** 每張插圖的狀態；還沒有插圖時是空物件。看不懂的那幾張當成沒有。檔案壞掉（不是合法 JSON）時丟錯，不拿空物件蓋掉它。 */
export function readPictures(dir: string): Pictures {
  const saved = readSaved(path.join(dir, FILES.assets), (text) => z.record(z.string(), z.unknown()).safeParse(JSON.parse(text)).data);
  return Object.fromEntries(Object.entries(saved ?? {}).flatMap(([key, entry]) => (fits(savedPicture, entry) ? [[key, entry]] : [])));
}

export const savePictures = (dir: string, pictures: Pictures): void =>
  writeFileAtomic(path.join(dir, FILES.assets), JSON.stringify(pictures, null, 2) + '\n');

export function savePictureFile(dir: string, name: string, data: Uint8Array): void {
  fs.mkdirSync(path.join(dir, FILES.assetsDir), { recursive: true });
  writeFileAtomic(path.join(dir, FILES.assetsDir, name), data);
}

/** 圖檔的完整路徑；只看檔名，不會跳出這堂課的插圖資料夾。 */
export const pictureFile = (dir: string, name: string): string => path.join(dir, FILES.assetsDir, path.basename(name));
