// 從網頁接續終端機的課：把在那邊匯入的教材收下來。
import fs from 'node:fs';
import path from 'node:path';
import type { Material } from '../../shared/schemas/materials.ts';
import type { LessonEvent } from '../../shared/schemas/records.ts';
import { isErrno } from '../files/index.ts';
import { originalFile } from './terminal-materials.ts';
import { MaterialProblem, type Uploads } from './uploads.ts';

/**
 * 把課程資料夾裡的原檔讀好。讀不出來的略過，教案裡已經有重點。
 * events 給還沒收過的，held 是這堂課已經有的教材。
 */
export async function adoptMaterials(uploads: Uploads, dir: string, events: LessonEvent[], held: Material[]): Promise<Material[]> {
  const out: Material[] = [];
  for (const { name, type, material } of events) {
    if (name !== 'learner_said' || type !== 'material' || !material) continue;
    const { url, path: at } = material;
    try {
      if (url !== undefined) {
        if (![...held, ...out].some((m) => m.url === url)) out.push(uploads.addUrl(url));
      } else if (at !== undefined) {
        const file = originalFile(dir, at);
        if (fs.lstatSync(file).isFile()) out.push(await uploads.addFile(material.name ?? path.basename(file), fs.readFileSync(file)));
      }
    } catch (e) {
      if (!(e instanceof MaterialProblem) && !isErrno(e, 'ENOENT')) throw e;
    }
  }
  return out;
}
