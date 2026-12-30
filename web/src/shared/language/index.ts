import type { Language } from '@lib/shared/lesson.ts';
import { useSyncExternalStore } from 'react';
import { TEXTS, type Text } from '@/shared/text/index.ts';

// 整個網頁現在用哪種語言。選過的由 server 寫在 <html data-language>，第一次畫就是對的，不會先閃一下另一種。

const page = document.documentElement;
const listeners = new Set<() => void>();
/** 沒選過就照瀏覽器：zh 開頭是中文，其他是英文。 */
const fromBrowser = (): Language => (/^zh\b/i.test(navigator.language) ? 'zh-Hant' : 'en');
let current: Language = page.dataset.language === 'en' || page.dataset.language === 'zh-Hant' ? page.dataset.language : fromBrowser();
page.lang = current;

/** 換整個網頁的語言；記進 server 由 useLanguageChoice 做。錯誤：無。副作用：改 <html lang>，用到文字的元件重畫。 */
export function setLanguage(language: Language): void {
  current = language;
  page.lang = language;
  for (const changed of listeners) changed();
}
const subscribe = (changed: () => void) => {
  listeners.add(changed);
  return () => { listeners.delete(changed); };
};

/** 現在的介面語言，換了會重畫。loading、錯誤、空資料：不會發生。副作用：無。 */
export const useLanguage = (): Language => useSyncExternalStore(subscribe, () => current);
/** 現在語言的全部文字，換了會重畫。loading、錯誤、空資料：不會發生。副作用：無。同一種語言是同一個參考。 */
export const useText = (): Text => TEXTS[useLanguage()];
