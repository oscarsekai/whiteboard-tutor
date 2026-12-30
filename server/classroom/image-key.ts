// 生圖服務的 key。不寫進任何檔案或訊息。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isErrno } from '../files/index.ts';

/** 先讀環境變數 GEMINI_API_KEY，沒有就讀 ~/.config/whiteboard-tutor/env 裡 GEMINI_API_KEY= 那行；都沒有時 null。 */
export function readApiKey(): string | null {
  const given = process.env.GEMINI_API_KEY?.trim();
  if (given) return given;
  let text: string;
  try {
    text = fs.readFileSync(path.join(os.homedir(), '.config', 'whiteboard-tutor', 'env'), 'utf8');
  } catch (e) {
    if (isErrno(e, 'ENOENT')) return null;
    throw e;
  }
  const m = /^\s*(?:export\s+)?GEMINI_API_KEY\s*=\s*(.*)$/m.exec(text);
  return m?.[1].trim().replace(/^(['"])(.*)\1$/, '$2') || null;
}
