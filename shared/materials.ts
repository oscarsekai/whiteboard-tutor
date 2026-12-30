// 教材的上限與「為什麼收不下」的說法，server 與網頁共用。只有常數與純函式：沒有副作用、不丟錯。
import type { Material } from './lesson.ts';
import { MATERIAL_MAX_BYTES } from './rules.mjs';

/** 一堂課合計的上限。 */
export const MATERIAL_LIMIT = { chars: 150_000, images: 20 };
export const MATERIAL_MAX_MB = MATERIAL_MAX_BYTES / 1024 / 1024;
const LIMIT_TEXT = `一堂課的教材最多 ${MATERIAL_LIMIT.chars / 10_000} 萬字、${MATERIAL_LIMIT.images} 張圖`;

/** 收不下一份教材的原因，照錯誤碼對固定文字。 */
export const MATERIAL_PROBLEMS = {
  unsupported: '只接受 PDF、圖片（png、jpg、webp、gif）與純文字（txt、md）',
  too_big: `檔案太大，單檔最多 ${MATERIAL_MAX_MB} MB`,
  broken: '檔案壞掉或讀不出來',
  empty_file: '檔案是空的',
  encrypted: '檔案有密碼，請先解除密碼',
  over_limit: `超過上限，${LIMIT_TEXT}`,
  too_long: '超過這位老師能收的長度，請換短一點的，或換一位老師',
  bad_url: '網址不對，要以 http:// 或 https:// 開頭',
};
export const MATERIAL_GONE = '放太久已經刪除了，請重新附上';
export type MaterialProblemCode = keyof typeof MATERIAL_PROBLEMS;

/** 超過一堂課上限的是哪一種、加到哪一份超過的；count 是到那一份的合計。 */
export interface OverLimit { name: string; count: number; unit: 'chars' | 'images' }

/** 加起來有沒有超過一堂課的上限；沒有超過時 null。 */
export function findOverLimit(materials: Pick<Material, 'name' | 'chars' | 'images'>[]): OverLimit | null {
  let chars = 0;
  let images = 0;
  for (const m of materials) {
    chars += m.chars;
    images += m.images;
    if (chars > MATERIAL_LIMIT.chars) return { name: m.name, count: chars, unit: 'chars' };
    if (images > MATERIAL_LIMIT.images) return { name: m.name, count: images, unit: 'images' };
  }
  return null;
}

/** 同上，寫成 server 錯誤的說明。 */
export function overLimit(materials: Pick<Material, 'name' | 'chars' | 'images'>[]): string | null {
  const over = findOverLimit(materials);
  return over && `加上「${over.name}」後合計 ${over.count} ${over.unit === 'chars' ? '字' : '張圖'}，${LIMIT_TEXT}`;
}
