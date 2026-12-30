// 首頁附上的教材：附上時就讀好存起來，開課後搬進課程資料夾。沒開課的 24 小時後刪除。
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { MATERIAL_LIMIT, MATERIAL_PROBLEMS, type MaterialProblemCode } from '../../shared/materials.ts';
import { baseName, charCount, fileExt, MATERIAL_TYPES, materialFileCode, materialUrlProblem } from '../../shared/rules.ts';
import { savedMaterial, type Material, type SavedMaterial } from '../../shared/schemas/materials.ts';
import { BrokenFile, readSaved } from '../files/index.ts';
import type { Extracted } from './extract-worker.ts';
import { FILES } from './names.ts';

const EXTRACT_TIMEOUT_MS = 60_000;
/** 一份教材的資料夾裡：說明與抽出來的文字。 */
const META = 'meta.json';
const TEXT = 'text.txt';

/** 這份教材收不下。 */
export class MaterialProblem extends Error {
  code: MaterialProblemCode;
  constructor(code: MaterialProblemCode) {
    super(MATERIAL_PROBLEMS[code]);
    this.code = code;
  }
}

function extract(bytes: Uint8Array, mimeType: string): Promise<Extracted> {
  return new Promise((resolve) => {
    const worker = new Worker(new URL('./extract-worker.ts', import.meta.url), {
      workerData: { bytes, mimeType, maxImages: MATERIAL_LIMIT.images }, resourceLimits: { maxOldGenerationSizeMb: 1024 },
    });
    const done = (r: Extracted) => {
      clearTimeout(timer);
      void worker.terminate();
      resolve(r);
    };
    const timer = setTimeout(() => done({ ok: false, code: 'broken' }), EXTRACT_TIMEOUT_MS);
    worker.once('message', done);
    worker.once('error', () => done({ ok: false, code: 'broken' }));
  });
}

const publicPart = ({ files: _files, ...m }: SavedMaterial): Material => m;

export function openUploads(root: string, keepMs: number) {
  const base = path.join(root, 'materials');
  const folder = (id: string): string | null => (/^[a-f0-9-]{36}$/.test(id) ? path.join(base, id) : null);
  const readMeta = (dir: string): SavedMaterial | null => {
    try {
      return savedMaterial.parse(JSON.parse(fs.readFileSync(path.join(dir, META), 'utf8')));
    } catch {
      return null; // 已經刪除，或還沒寫完
    }
  };
  const store = (m: Omit<Material, 'id' | 'at'>, text: string, images: { mimeType: string; data: Uint8Array }[]): Material => {
    const id = crypto.randomUUID();
    const dir = path.join(base, id);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    if (text) fs.writeFileSync(path.join(dir, TEXT), text);
    const files = images.map((img, i) => {
      const file = `${i + 1}.${img.mimeType.split('/').pop()}`;
      fs.writeFileSync(path.join(dir, file), img.data);
      return { file, mimeType: img.mimeType };
    });
    const meta: SavedMaterial = { ...m, id, at: new Date().toISOString(), files };
    fs.writeFileSync(path.join(dir, META), JSON.stringify(meta));
    return publicPart(meta);
  };
  const expired = (m: SavedMaterial): boolean => Date.now() - Date.parse(m.at) >= keepMs;
  const sweep = (): void => {
    if (!fs.existsSync(base)) return;
    for (const id of fs.readdirSync(base)) {
      const m = readMeta(path.join(base, id));
      if (!m || expired(m)) fs.rmSync(path.join(base, id), { recursive: true, force: true });
    }
  };
  const timer = setInterval(sweep, Math.min(keepMs, 60 * 60_000));
  timer.unref();

  return {
    sweep,
    async addFile(name: string, data: Uint8Array): Promise<Material> {
      // 檔名會寫進給老師的內容，換行這類字元拿掉
      const shown = baseName(name)?.normalize('NFC').replace(/\p{Cc}+/gu, ' ').trim() || '教材';
      const problem = materialFileCode(shown, data.length);
      if (problem) throw new MaterialProblem(problem);
      const mimeType = Object.entries(MATERIAL_TYPES).find(([ext]) => ext === fileExt(shown))?.[1];
      if (!mimeType) throw new MaterialProblem('unsupported');
      const r = await extract(data, mimeType);
      if (!r.ok) throw new MaterialProblem(r.code === 'too_many_images' ? 'over_limit' : r.code);
      const chars = charCount(r.text);
      if (!chars && !r.images.length) throw new MaterialProblem('empty_file');
      if (chars > MATERIAL_LIMIT.chars) throw new MaterialProblem('over_limit');
      return store({ kind: r.images.length ? 'images' : 'text', name: shown, chars, images: r.images.length }, r.text, r.images);
    },
    addUrl(url: string): Material {
      if (materialUrlProblem(url)) throw new MaterialProblem('bad_url');
      return store({ kind: 'url', name: url.trim(), url: url.trim(), chars: 0, images: 0 }, '', []);
    },
    /** 還沒開課的教材；過期或已刪除時 null。 */
    get(id: string): Material | null {
      const dir = folder(id);
      const m = dir && readMeta(dir);
      return m && !expired(m) ? publicPart(m) : null;
    },
    remove(id: string): boolean {
      const dir = folder(id);
      if (!dir || !fs.existsSync(dir)) return false;
      fs.rmSync(dir, { recursive: true, force: true });
      return true;
    },
    /** 搬進課程資料夾，跟著這堂課走。有一份搬不動就全部留在原位並丟錯。 */
    attach(lessonDir: string, ids: string[]): void {
      fs.mkdirSync(path.join(lessonDir, FILES.attachmentsDir), { recursive: true });
      const moved: { from: string; to: string }[] = [];
      try {
        for (const id of ids) {
          const from = folder(id);
          if (!from) continue;
          const to = path.join(lessonDir, FILES.attachmentsDir, id);
          fs.renameSync(from, to);
          moved.push({ from, to });
        }
      } catch (e) {
        for (const m of moved) fs.renameSync(m.to, m.from);
        throw e;
      }
    },
    detach(lessonDir: string, id: string): void {
      if (folder(id)) fs.rmSync(path.join(lessonDir, FILES.attachmentsDir, id), { recursive: true, force: true });
    },
  };
}
export type Uploads = ReturnType<typeof openUploads>;

/** 一份教材的內容：檔案有文字或圖片，網址只有網址。 */
export interface LoadedMaterial { name: string; text?: string; url?: string; images?: { mimeType: string; data: Buffer }[] }

/** 這堂課的教材內容，準備交給老師。 */
export function loadMaterials(lessonDir: string, materials: Material[]): LoadedMaterial[] {
  return materials.map((m) => {
    if (m.kind === 'url') return { name: m.name, url: m.url };
    const dir = path.join(lessonDir, FILES.attachmentsDir, m.id);
    const file = path.join(dir, META);
    const meta = readSaved(file, (text) => savedMaterial.parse(JSON.parse(text)));
    if (!meta) throw new BrokenFile(file, '檔案不見了');
    return {
      name: m.name,
      text: m.chars ? fs.readFileSync(path.join(dir, TEXT), 'utf8') : '',
      images: meta.files.map((f) => ({ mimeType: f.mimeType, data: fs.readFileSync(path.join(dir, path.basename(f.file))) })),
    };
  });
}
