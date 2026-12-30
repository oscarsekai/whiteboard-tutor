// AI 插圖：server 看到 picture 指令時在背景呼叫生圖服務，圖存進課程資料夾的 assets/，
// 狀態記在 assets.json（pending／ready／failed），重新整理、重連、複習包都讀得到。key 不寫進任何檔案或訊息。
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readSaved } from '../files/index.ts';
import { FILES, readLessonHead, writeFileAtomic } from '../library/store.mjs';
import { isPicture, lessonLanguage, pictureKey } from '../../shared/rules.mjs';
import { requestImage, IMAGE_TIMEOUT_MS } from './adapters/image.mjs';

const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };

/** 圖檔名。編號是老師取的，可能帶 `../`：只有單純的字元才直接當檔名，其他用摘要代替，檔案才不會存到課程資料夾外面。 */
const fileName = (key) => (/^[\p{L}\p{N}_-][\p{L}\p{N}._-]{0,79}$/u.test(key) ? key : crypto.createHash('sha256').update(key).digest('hex').slice(0, 32));

/** 固定的畫風說明，前後包住老師的 prompt；老師只描述畫面內容與標籤字。 */
const STYLE_BEFORE = 'Hand-drawn sketch illustration for a whiteboard lesson. Style: off-white paper background, light watercolor washes with clean black ink outlines, simple composition with plenty of white space.';
const LABELS = { 'zh-Hant': 'Traditional Chinese (繁體中文)', en: 'English' };
const styleAfter = (language) => `All labels written on the image must be in ${LABELS[language]} exactly as given. No border, no frame, no watermark, no signature. Landscape 16:9 aspect ratio.`;

function buildPrompt(prompt, language) {
  return `${STYLE_BEFORE}\n\nContent: ${prompt}\n\n${styleAfter(language)}`;
}

/** 先讀環境變數 GEMINI_API_KEY，沒有就讀 ~/.config/whiteboard-tutor/env 裡 GEMINI_API_KEY= 那行。 */
export function readApiKey() {
  if (process.env.GEMINI_API_KEY?.trim()) return process.env.GEMINI_API_KEY.trim();
  let text;
  try {
    text = fs.readFileSync(path.join(os.homedir(), '.config', 'whiteboard-tutor', 'env'), 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw e;
  }
  const m = /^\s*(?:export\s+)?GEMINI_API_KEY\s*=\s*(.*)$/m.exec(text);
  const v = m?.[1].trim().replace(/^(['"])(.*)\1$/, '$2');
  return v || null;
}

/** assets.json 的內容；還沒有插圖時是空物件。檔案壞掉（不是合法 JSON）時丟錯，不拿空物件蓋掉它。 */
export function readAssets(dir) {
  const file = path.join(dir, FILES.assets);
  return readSaved(file, JSON.parse) ?? {};
}

/**
 * 背景生圖。onChange(key, entry) 在狀態改變時呼叫（server 用來推 SSE）。
 * 同一個 key 同時只跑一次；已經 ready／failed 的不再跑。
 */
export function createIllustrator(dir, onChange) {
  const running = new Map(); // key → 生圖中的 Promise
  const assets = readAssets(dir);
  let stopped = false;
  const save = (key, entry) => {
    if (stopped) return;
    assets[key] = entry;
    writeFileAtomic(path.join(dir, FILES.assets), JSON.stringify(assets, null, 2) + '\n');
    onChange(key, entry);
  };
  const scrub = (msg, key) => (key ? String(msg).split(key).join('***') : String(msg));

  async function generate(cmd) {
    const key = pictureKey(cmd);
    const base = { id: cmd.id, turn: cmd.turn };
    save(key, { ...base, status: 'pending' });
    let apiKey = null;
    try {
      apiKey = readApiKey();
      if (!apiKey) throw new Error('沒有生圖用的 key：設定環境變數 GEMINI_API_KEY，或寫進 ~/.config/whiteboard-tutor/env');
      const img = await requestImage(buildPrompt(String(cmd.describe), lessonLanguage(readLessonHead(dir))), apiKey);
      if (stopped) return;
      const file = `${fileName(key)}.${EXT[img.mimeType] ?? 'png'}`;
      fs.mkdirSync(path.join(dir, FILES.assetsDir), { recursive: true });
      writeFileAtomic(path.join(dir, FILES.assetsDir, file), img.data);
      save(key, { ...base, status: 'ready', file, mimeType: img.mimeType });
    } catch (e) {
      // 生圖失敗是預期內的結果：轉成 failed 狀態（白板頁顯示「插圖沒畫成」），原因寫進 stderr 與狀態檔
      const reason = scrub(e.name === 'TimeoutError' ? `生圖服務 ${IMAGE_TIMEOUT_MS / 1000} 秒內沒有回應` : e.message, apiKey);
      process.stderr.write(`插圖 ${key} 沒畫成：${reason}\n`);
      save(key, { ...base, status: 'failed', reason });
    }
  }

  return {
    assets,
    /** 沒有在生圖時照檔案重讀：另一個程序（終端機那邊的白板 server）可能畫了新的。 */
    reload() {
      if (running.size || stopped) return;
      for (const key of Object.keys(assets)) delete assets[key];
      Object.assign(assets, readAssets(dir));
    },
    /** 看到一條指令：是還沒生成（或上次 server 中途結束、停在 pending）的插圖就在背景生圖。 */
    see(cmd) {
      if (!isPicture(cmd)) return;
      const key = pictureKey(cmd);
      const st = assets[key]?.status;
      if (running.has(key) || st === 'ready' || st === 'failed') return;
      running.set(key, generate(cmd).finally(() => running.delete(key)));
    },
    /** 等還在生的插圖都有結果（每張最多 60 秒，由生圖逾時保證）；server 收尾、匯出複習包前用。 */
    settled: () => Promise.all(running.values()),
    /** 課程資料夾要移走了：還在生的圖回來也不再寫入。 */
    stop() { stopped = true; },
  };
}
