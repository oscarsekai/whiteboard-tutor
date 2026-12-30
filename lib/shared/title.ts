/** 課名最多幾個字。 */
export const TITLE_MAX = 80;

/** 存進課程的課名：去掉前後空白，太長的截掉。不丟錯。副作用：無。 */
export const lessonTitle = (text: string): string => Array.from(text.trim()).slice(0, TITLE_MAX).join('');
