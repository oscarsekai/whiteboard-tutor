// AI 插圖：看到 picture 指令時在背景呼叫生圖服務，圖存進課程資料夾，
// 狀態（pending／ready／failed）也存檔，重新整理、重連、複習包都讀得到。
import crypto from 'node:crypto';
import { isPicture, lessonLanguage, pictureKey, type Language } from '../../shared/rules.ts';
import type { SavedPicture } from '../../shared/schemas/pictures.ts';
import type { BoardCommand } from '../../shared/schemas/records.ts';
import { pictureFile, pictureOf, readPictures, savePictureFile, savePictures } from '../library/pictures.ts';
import { readLessonHead } from '../library/store.ts';
import { IMAGE_TIMEOUT_MS, requestImage } from './adapters/image.ts';
import { readApiKey } from './image-key.ts';

const EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };

/** 圖檔名。編號是老師取的，可能帶 `../`：只有單純的字元才直接當檔名，其他用摘要代替，檔案才不會存到課程資料夾外面。 */
const fileName = (key: string): string =>
  (/^[\p{L}\p{N}_-][\p{L}\p{N}._-]{0,79}$/u.test(key) ? key : crypto.createHash('sha256').update(key).digest('hex').slice(0, 32));

/** 固定的畫風說明，前後包住老師的 prompt；老師只描述畫面內容與標籤字。 */
const STYLE_BEFORE = [
  'Hand-drawn sketch illustration for a whiteboard lesson.',
  'Style: off-white paper background, light watercolor washes with clean black ink outlines,',
  'simple composition with plenty of white space.',
].join(' ');
const LABELS: Record<Language, string> = { 'zh-Hant': 'Traditional Chinese (繁體中文)', en: 'English' };
const styleAfter = (language: Language): string => [
  `All labels written on the image must be in ${LABELS[language]} exactly as given.`,
  'No border, no frame, no watermark, no signature. Landscape 16:9 aspect ratio.',
].join(' ');
const buildPrompt = (prompt: string, language: Language): string =>
  `${STYLE_BEFORE}\n\nContent: ${prompt}\n\n${styleAfter(language)}`;

function reasonOf(e: unknown, apiKey: string | null): string {
  if (!(e instanceof Error)) throw e;
  const reason = e.name === 'TimeoutError' ? `生圖服務 ${IMAGE_TIMEOUT_MS / 1000} 秒內沒有回應` : e.message;
  return apiKey ? reason.split(apiKey).join('***') : reason;
}

/**
 * 背景生圖。onChange(key, entry) 在狀態改變時呼叫（server 用來推 SSE）。
 * 同一個 key 同時只跑一次；已經 ready／failed 的不再跑。
 */
export function createIllustrator(dir: string, onChange: (key: string, entry: SavedPicture) => void) {
  const running = new Map<string, Promise<void>>();
  const assets = readPictures(dir);
  let stopped = false;
  /** 看得懂狀態的每一張。 */
  const known = (): [key: string, SavedPicture][] => Object.entries(assets).flatMap(([key, entry]) => {
    const picture = pictureOf(entry);
    return picture ? [[key, picture]] : [];
  });
  const save = (key: string, entry: SavedPicture): void => {
    if (stopped) return;
    assets[key] = entry;
    savePictures(dir, assets);
    onChange(key, entry);
  };

  async function generate(cmd: BoardCommand): Promise<void> {
    const key = pictureKey(cmd);
    const base = { id: cmd.id, turn: cmd.turn };
    save(key, { ...base, status: 'pending' });
    let apiKey: string | null = null;
    try {
      apiKey = readApiKey();
      if (!apiKey) throw new Error('沒有生圖用的 key：設定環境變數 GEMINI_API_KEY，或寫進 ~/.config/whiteboard-tutor/env');
      const img = await requestImage(buildPrompt(String(cmd.describe), lessonLanguage(readLessonHead(dir))), apiKey);
      if (stopped) return;
      const file = `${fileName(key)}.${EXT[img.mimeType] ?? 'png'}`;
      savePictureFile(dir, file, img.data);
      save(key, { ...base, status: 'ready', file, mimeType: img.mimeType });
    } catch (e) {
      // 生圖失敗是預期內的結果：轉成 failed 狀態（白板頁顯示「插圖沒畫成」），原因寫進 stderr 與狀態檔
      const reason = reasonOf(e, apiKey);
      process.stderr.write(`插圖 ${key} 沒畫成：${reason}\n`);
      save(key, { ...base, status: 'failed', reason });
    }
  }

  return {
    known,
    /** 畫好的那張圖在哪；名稱不在清單裡時 null。 */
    find(name: string): { file: string; mimeType: string } | null {
      const [, entry] = known().find(([, a]) => a.status === 'ready' && a.file === name) ?? [];
      return entry?.file ? { file: pictureFile(dir, entry.file), mimeType: entry.mimeType || 'application/octet-stream' } : null;
    },
    /** 沒有在生圖時照檔案重讀：另一個程序（終端機那邊的白板 server）可能畫了新的。 */
    reload(): void {
      if (running.size || stopped) return;
      for (const key of Object.keys(assets)) delete assets[key];
      Object.assign(assets, readPictures(dir));
    },
    /** 看到一條指令：是還沒生成（或上次 server 中途結束、停在 pending）的插圖就在背景生圖。 */
    see(cmd: BoardCommand): void {
      if (!isPicture(cmd)) return;
      const key = pictureKey(cmd);
      const st = pictureOf(assets[key])?.status;
      if (running.has(key) || st === 'ready' || st === 'failed') return;
      running.set(key, generate(cmd).finally(() => running.delete(key)));
    },
    /** 等還在生的插圖都有結果（每張最多 60 秒，由生圖逾時保證）；server 收尾、匯出複習包前用。 */
    settled: (): Promise<unknown> => Promise.all(running.values()),
    /** 課程資料夾要移走了：還在生的圖回來也不再寫入。 */
    stop(): void { stopped = true; },
  };
}
export type Illustrator = ReturnType<typeof createIllustrator>;
