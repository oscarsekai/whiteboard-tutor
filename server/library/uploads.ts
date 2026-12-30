// 教材：附上時就讀好存起來，開課後搬進課程資料夾。沒開課的 24 小時後刪除。
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { z } from 'zod';
import { BrokenFile, isErrno, readSaved } from '../files/index.ts';
import { MATERIAL_LIMIT, MATERIAL_PROBLEMS, type MaterialProblemCode } from '../../shared/materials.ts';
import { baseName, charCount, fileExt, MATERIAL_TYPES, materialFileCode, materialUrlProblem } from '../../shared/rules.mjs';
import type { MaterialForTeacher } from '../teacher/index.ts';
import type { Extracted } from './extract-worker.ts';
import type { Material } from '../../shared/lesson.ts';

const EXTRACT_TIMEOUT_MS = 60_000;
/** 課程資料夾裡放教材的地方；`materials/` 是終端機上課匯入的原檔。 */
const LESSON_DIR = 'attachments';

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
    const worker = new Worker(new URL('./extract-worker.ts', import.meta.url), { workerData: { bytes, mimeType, maxImages: MATERIAL_LIMIT.images }, resourceLimits: { maxOldGenerationSizeMb: 1024 } });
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

const metaSchema = z.object({ id: z.string(), kind: z.enum(['text', 'images', 'url']), name: z.string(), url: z.string().optional(), chars: z.number(), images: z.number(), at: z.string(), files: z.array(z.object({ file: z.string(), mimeType: z.string() })) });
type Meta = z.infer<typeof metaSchema>;
const publicPart = ({ files: _files, ...m }: Meta): Material => m;

export function openUploads(root: string, keepMs: number) {
  const base = path.join(root, 'materials');
  const folder = (id: string): string | null => (/^[a-f0-9-]{36}$/.test(id) ? path.join(base, id) : null);
  const readMeta = (dir: string): Meta | null => {
    try {
      return metaSchema.parse(JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8')));
    } catch {
      return null; // 已經刪除，或還沒寫完
    }
  };
  const store = (m: Omit<Meta, 'id' | 'at' | 'files'>, text: string, images: { mimeType: string; data: Uint8Array }[]): Material => {
    const id = crypto.randomUUID();
    const dir = path.join(base, id);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    if (text) fs.writeFileSync(path.join(dir, 'text.txt'), text);
    const files = images.map((img, i) => {
      const file = `${i + 1}.${img.mimeType.split('/').pop()}`;
      fs.writeFileSync(path.join(dir, file), img.data);
      return { file, mimeType: img.mimeType };
    });
    const meta: Meta = { ...m, id, at: new Date().toISOString(), files };
    fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta));
    return publicPart(meta);
  };
  const expired = (m: Meta): boolean => Date.now() - Date.parse(m.at) >= keepMs;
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
      fs.mkdirSync(path.join(lessonDir, LESSON_DIR), { recursive: true });
      const moved: { from: string; to: string }[] = [];
      try {
        for (const id of ids) {
          const from = folder(id);
          if (!from) continue;
          const to = path.join(lessonDir, LESSON_DIR, id);
          fs.renameSync(from, to);
          moved.push({ from, to });
        }
      } catch (e) {
        for (const m of moved) fs.renameSync(m.to, m.from);
        throw e;
      }
    },
    detach(lessonDir: string, id: string): void {
      if (folder(id)) fs.rmSync(path.join(lessonDir, LESSON_DIR, id), { recursive: true, force: true });
    },
  };
}
export type Uploads = ReturnType<typeof openUploads>;

/** 這堂課的教材內容，準備交給老師。 */
export function loadMaterials(lessonDir: string, materials: Material[]): MaterialForTeacher[] {
  return materials.map((m) => {
    if (m.kind === 'url') return { name: m.name, url: m.url };
    const dir = path.join(lessonDir, LESSON_DIR, m.id);
    const file = path.join(dir, 'meta.json');
    const meta = readSaved(file, (text) => metaSchema.parse(JSON.parse(text)));
    if (!meta) throw new BrokenFile(file, '檔案不見了');
    return {
      name: m.name,
      text: m.chars ? fs.readFileSync(path.join(dir, 'text.txt'), 'utf8') : '',
      images: meta.files.map((f) => ({ mimeType: f.mimeType, data: fs.readFileSync(path.join(dir, path.basename(f.file))) })),
    };
  });
}

/** 從網頁接續終端機的課：把在那邊匯入、存在課程資料夾裡的原檔讀好。讀不出來的略過，教案裡已經有重點。events 給還沒收過的，held 是這堂課已經有的教材。 */
export async function adoptMaterials(uploads: Uploads, lessonDir: string, events: { name: string; type?: string; material?: unknown }[], held: Material[]): Promise<Material[]> {
  const out: Material[] = [];
  const own = path.join(lessonDir, 'materials');
  for (const e of events) {
    if (e.name !== 'learner_said' || e.type !== 'material' || typeof e.material !== 'object' || e.material === null) continue;
    const m: { url?: unknown; path?: unknown; name?: unknown } = e.material;
    try {
      if (typeof m.url === 'string') {
        if (![...held, ...out].some((x) => x.url === m.url)) out.push(uploads.addUrl(m.url));
      } else if (typeof m.path === 'string') {
        // 只讀課程資料夾裡的那一份，紀錄裡寫別的路徑也不跟過去
        const file = path.join(own, path.basename(m.path));
        if (fs.lstatSync(file).isFile()) out.push(await uploads.addFile(typeof m.name === 'string' ? m.name : path.basename(file), fs.readFileSync(file)));
      }
    } catch (err) {
      if (!(err instanceof MaterialProblem) && !isErrno(err, 'ENOENT')) throw err;
    }
  }
  return out;
}
