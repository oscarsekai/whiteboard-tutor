import type { TutorDraft } from '@/features/tutors/types/index.ts';

// 沒存的表單只留在這個分頁的記憶體：換頁還在，重新整理就清掉。
// key：新增是 new，修改是那位老師的編號。
const drafts = new Map<string, TutorDraft>();

/** 這張表單的暫存；沒有時 null。錯誤：無。副作用：無。 */
export const readDraft = (key: string): TutorDraft | null => drafts.get(key) ?? null;
/** 記下這張表單打到一半的內容。錯誤：無，只放在記憶體。副作用：改這個分頁記憶體裡的暫存。 */
export const writeDraft = (key: string, draft: TutorDraft): void => { drafts.set(key, draft); };
/** 存好或刪掉之後不用再留。錯誤：無，本來就沒有也可以。副作用：清掉這份暫存。 */
export const clearDraft = (key: string): void => { drafts.delete(key); };
