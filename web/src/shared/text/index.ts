import type { Language } from '@shared/lesson.ts';
import { en } from './en/index.ts';
import { zh, type Text } from './zh/index.ts';

export type { Text } from './zh/index.ts';
/** 網頁的全部文字，中英各一份；元件用 useText 拿現在語言的那份。錯誤：無，兩份少了哪一條型別檢查會擋。副作用：無。 */
export const TEXTS: Record<Language, Text> = { 'zh-Hant': zh, en };

/** 照代碼找固定文字；沒有這個代碼時 undefined。錯誤：無。副作用：無。 */
export const lookup = (texts: Record<string, string>, code: string | null): string | undefined =>
  code !== null && Object.hasOwn(texts, code) ? texts[code] : undefined;
