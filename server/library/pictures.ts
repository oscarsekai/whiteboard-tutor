// 課程資料夾裡的插圖：狀態與圖檔。
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { readablePicture, savedPicture, type SavedPicture } from '../../shared/schemas/pictures.ts';
import { fits, readSaved, writeFileAtomic } from '../files/index.ts';
import { FILES } from './names.ts';

/** 每張插圖存著的原樣，看不懂的也在裡面：存回去時不能弄丟。要用哪一張時經過 pictureOf。 */
export type Pictures = Record<string, unknown>;

/** 每張插圖存著的原樣；還沒有插圖時是空物件。檔案壞掉（不是合法 JSON）時丟錯，不拿空物件蓋掉它。 */
export const readPictures = (dir: string): Pictures =>
  readSaved(path.join(dir, FILES.assets), (text) => z.record(z.string(), z.unknown()).safeParse(JSON.parse(text)).data) ?? {};

/** 一張插圖的狀態；其他欄位看不懂的當成沒給，連狀態都看不懂、還沒有這一張時 null。合格的照原樣回傳，欄位順序不變。 */
export function pictureOf(entry: unknown): SavedPicture | null {
  if (fits(savedPicture, entry)) return entry;
  return readablePicture.safeParse(entry).data ?? null;
}

export const savePictures = (dir: string, pictures: Pictures): void =>
  writeFileAtomic(path.join(dir, FILES.assets), JSON.stringify(pictures, null, 2) + '\n');

export function savePictureFile(dir: string, name: string, data: Uint8Array): void {
  fs.mkdirSync(path.join(dir, FILES.assetsDir), { recursive: true });
  writeFileAtomic(path.join(dir, FILES.assetsDir, name), data);
}

/** 圖檔的完整路徑；只看檔名，不會跳出這堂課的插圖資料夾。 */
export const pictureFile = (dir: string, name: string): string => path.join(dir, FILES.assetsDir, path.basename(name));
