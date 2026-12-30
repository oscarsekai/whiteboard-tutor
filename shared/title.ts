/** 課名最多幾個字。 */
export const TITLE_MAX = 80;

/** 存進課程的課名：去掉前後空白，太長的截掉。不丟錯。副作用：無。 */
export const lessonTitle = (text: string): string => Array.from(text.trim()).slice(0, TITLE_MAX).join('');

const FILE_TITLE_MAX = 24;
/** 下載的檔名用的短標題：只留第一句、最多 24 個字。標題常是學習者打的整句話，後面可能有他自己的事，檔案會傳給別人。 */
export function shortTitle(title: string): string {
  const first = title.trim().split(/[，。！？；\n]|[,.!?;](?=\s|$)/u)[0].trim() || title.trim();
  const chars = Array.from(first);
  return chars.length > FILE_TITLE_MAX ? `${chars.slice(0, FILE_TITLE_MAX).join('').trim()}…` : first;
}
