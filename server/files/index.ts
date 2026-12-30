// 自己存的檔怎麼讀、怎麼寫，不分哪一種檔。只給 server 與終端機用，網頁不能引用。
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

/** 是不是系統回報的這種錯誤，例如 ENOENT、EADDRINUSE。錯誤：不丟錯。副作用：無。 */
export const isErrno = (e: unknown, ...codes: string[]): boolean =>
  e instanceof Error && 'code' in e && typeof e.code === 'string' && codes.includes(e.code);

/**
 * 建好課程資料的根目錄，只有本人打得開；本來就有而別的帳號也打得開的，收成只有本人。只管這一層，擋住它就擋住裡面全部。
 * 錯誤：建不起來時照樣丟出；改不了權限（別人的資料夾、不支援的磁碟）時在終端機提醒，照常往下。副作用：建資料夾、改權限。
 */
export function openDataRoot(root: string): void {
  fs.mkdirSync(path.dirname(root), { recursive: true });
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  if (!(fs.statSync(root).mode & 0o077)) return;
  try {
    fs.chmodSync(root, 0o700);
  } catch (e) {
    process.stderr.write(`提醒：課程資料夾沒辦法設成只有你打得開：${e instanceof Error ? e.message : e}\n`);
  }
}

/** 我們自己存的檔讀不出來：壞掉、內容不對、沒有權限。訊息有完整路徑，只給終端機看，不送到網頁。副作用：無。 */
export class BrokenFile extends Error {
  constructor(file: string, cause: unknown) {
    super(`存檔讀不出來：${file}\n${cause instanceof Error ? cause.message : cause}`);
  }
}

/** 讀一個存檔，交給 parse 解讀；沒有這個檔時 null，其他情況都丟 BrokenFile。副作用：讀檔。 */
export function readSaved<T>(file: string, parse: (text: string) => T): T | null {
  try {
    return parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    if (isErrno(e, 'ENOENT')) return null;
    throw new BrokenFile(file, e);
  }
}

/** 內容合不合格式。合格就用原本那份資料：不補、不丟欄位，順序也不變。副作用：無。 */
export const fits = <T>(schema: z.ZodType<T>, data: unknown): data is T => schema.safeParse(data).success;

/** 同上，不合就丟錯並說哪裡不對。 */
export function assertFits<T>(schema: z.ZodType<T>, data: unknown): asserts data is T {
  const { error } = schema.safeParse(data);
  if (error) throw new Error(z.prettifyError(error));
}

/** 先寫暫存檔再改名：寫到一半失敗時原檔不變。錯誤：寫不進去就丟出。副作用：寫檔。 */
export function writeFileAtomic(file: string, content: string | Uint8Array, { mode }: { mode?: number } = {}): void {
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, content, { mode });
  fs.renameSync(tmp, file);
}
