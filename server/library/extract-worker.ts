// 在另一個執行緒讀教材：PDF 抽文字、沒有文字的頁面轉成圖片；圖片確認沒壞、太大的縮小。檔案內容不可信，讀壞了也不影響 server。
import path from 'node:path';
import { createRequire } from 'node:module';
import { parentPort, workerData } from 'node:worker_threads';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { charCount } from '../../shared/rules.ts';

export type Extracted =
  | { ok: true; text: string; images: { mimeType: string; data: Uint8Array }[] }
  | { ok: false; code: 'broken' | 'encrypted' | 'too_many_images' };

/** 圖片長邊上限：再大老師也看不出更多，只會變慢。 */
const IMAGE_MAX = 2000;
/** 一頁少於這麼多字就當作掃描的。 */
const PAGE_TEXT_MIN = 8;

/** 看內容開頭是哪一種圖：副檔名常常不對，而交給老師的格式寫錯會被拒收。都不是時 null。 */
function imageType(bytes: Uint8Array): string | null {
  const head = Buffer.from(bytes.subarray(0, 12)).toString('latin1');
  if (head.startsWith('\x89PNG')) return 'image/png';
  if (head.startsWith('\xff\xd8\xff')) return 'image/jpeg';
  if (head.startsWith('GIF8')) return 'image/gif';
  return head.startsWith('RIFF') && head.endsWith('WEBP') ? 'image/webp' : null;
}

async function image(bytes: Uint8Array): Promise<Extracted> {
  const mimeType = imageType(bytes);
  if (!mimeType) return { ok: false, code: 'broken' };
  const img = await loadImage(Buffer.from(bytes));
  if (!img.width || !img.height) return { ok: false, code: 'broken' };
  const scale = Math.min(1, IMAGE_MAX / Math.max(img.width, img.height));
  if (scale === 1 && mimeType !== 'image/gif') return { ok: true, text: '', images: [{ mimeType, data: bytes }] };
  const canvas = createCanvas(Math.max(1, Math.round(img.width * scale)), Math.max(1, Math.round(img.height * scale)));
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
  return { ok: true, text: '', images: [{ mimeType: 'image/png', data: canvas.toBuffer('image/png') }] };
}

async function pdf(bytes: Uint8Array, maxImages: number): Promise<Extracted> {
  const base = path.dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'));
  const doc = await getDocument({
    data: bytes, verbosity: 0, useSystemFonts: false,
    cMapUrl: `${base}/cmaps/`, cMapPacked: true, standardFontDataUrl: `${base}/standard_fonts/`, wasmUrl: `${base}/wasm/`,
  }).promise;
  const texts: string[] = [];
  const scanned: number[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const { items } = await page.getTextContent();
    const raw = items.map((i) => ('str' in i ? i.str + (i.hasEOL ? '\n' : '') : '')).join('').trim();
    // PDF 常把「白」這類字存成部首符號，換回一般的字，老師才認得
    const text = raw.replace(/[\u2E80-\u2FDF]/g, (c) => c.normalize('NFKC'));
    if (charCount(text) >= PAGE_TEXT_MIN) texts.push(`（第 ${n} 頁）\n${text}`);
    else scanned.push(n);
  }
  if (scanned.length > maxImages) return { ok: false, code: 'too_many_images' };
  const images = [];
  for (const n of scanned) {
    const page = await doc.getPage(n);
    const size = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: Math.min(2, 1600 / Math.max(size.width, size.height)) });
    const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
    await page.render({ canvas, viewport }).promise;
    images.push({ mimeType: 'image/png', data: canvas.toBuffer('image/png') });
    texts.push(`（第 ${n} 頁是掃描的，見附上的圖片）`);
  }
  return { ok: true, text: texts.join('\n\n'), images };
}

function plain(bytes: Uint8Array): Extracted {
  for (const encoding of ['utf-8', 'big5']) {
    try {
      const text = new TextDecoder(encoding, { fatal: true }).decode(bytes);
      if (!text.includes('\0')) return { ok: true, text, images: [] };
    } catch {
      // 不是這種編碼，試下一種
    }
  }
  return { ok: false, code: 'broken' };
}

async function extract(bytes: Uint8Array, mimeType: string, maxImages: number): Promise<Extracted> {
  try {
    if (mimeType === 'application/pdf') return await pdf(bytes, maxImages);
    if (mimeType.startsWith('image/')) return await image(bytes);
    return plain(bytes);
  } catch (e) {
    return { ok: false, code: e instanceof Error && e.name === 'PasswordException' ? 'encrypted' : 'broken' };
  }
}

parentPort?.postMessage(await extract(workerData.bytes, workerData.mimeType, workerData.maxImages));
