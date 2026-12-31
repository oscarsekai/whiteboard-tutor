// 這位 AI 能不能帶這些教材：純判斷，不測 AI 也不讀檔。要先測的由 slow-check.ts 測完再問一次。
import type { Material } from '../../shared/schemas/materials.ts';

/** 什麼時候問的。adopted 是從終端機收下、還沒問過學習者的教材；後面有 unplanned 的是課還沒有教案。 */
export type Occasion = 'start' | 'attach' | 'adopted' | 'adopted_unplanned' | 'change' | 'change_unplanned';
/** images 是 null 代表收圖片，但還沒測過看不看得懂。 */
export interface Ability { images: boolean | null; canOpenUrls: boolean }
export interface Unreadable { id: string; name: string; reason: 'image' | 'url' }
/** ask：要學習者確認；check_first：要先測看不看得懂圖。items 是讀不到的那幾份，還沒測過的圖片也算。 */
export interface Verdict { can: 'yes' | 'ask' | 'no' | 'check_first'; items: Unreadable[] }

/** 有讀不到的時候怎麼辦。還沒有教案的課先收下，備課時會停下來說讀不到哪幾份。 */
const WHEN_UNREADABLE: Record<Occasion, 'yes' | 'ask' | 'no'> = {
  start: 'no', attach: 'no', adopted: 'ask', adopted_unplanned: 'yes', change: 'ask', change_unplanned: 'no',
};

/** 這位 AI 讀不到哪幾份。 */
export function unreadableBy({ images, canOpenUrls }: Ability, materials: Material[]): Unreadable[] {
  return materials.flatMap(({ id, name, kind }): Unreadable[] => {
    if (kind === 'images' && !images) return [{ id, name, reason: 'image' }];
    if (kind === 'url' && !canOpenUrls) return [{ id, name, reason: 'url' }];
    return [];
  });
}

export function canTake(ability: Ability, materials: Material[], when: Occasion): Verdict {
  const items = unreadableBy(ability, materials);
  if (ability.images === null && items.some((i) => i.reason === 'image')) return { can: 'check_first', items };
  return { can: items.length ? WHEN_UNREADABLE[when] : 'yes', items };
}

/** 沒測過的當成看不懂圖。 */
export const withoutWaiting = <A extends Ability>(ability: A): A => ({ ...ability, images: ability.images ?? false });

/** 不能再等測試的時候問的：不會回答 check_first。 */
export const canTakeNow = (ability: Ability, materials: Material[], when: Occasion): Verdict =>
  canTake(withoutWaiting(ability), materials, when);
