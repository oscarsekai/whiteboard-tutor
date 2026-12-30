/** 課程資料夾裡的檔名。只有課程庫用；別處要讀寫就用課程庫的函式。 */
export const FILES = {
  lesson: 'lesson.json',
  blueprint: 'blueprint.md',
  events: 'events.jsonl',
  commands: 'commands.jsonl',
  server: 'server.json',
  review: 'review.html',
  assets: 'assets.json',
  assetsDir: 'assets',
  /** 終端機上課匯入的原檔。 */
  materialsDir: 'materials',
  /** 首頁附上的教材，已經讀好。 */
  attachmentsDir: 'attachments',
  /** 從網頁上課的狀態；只在終端機上過的課沒有。 */
  home: 'home.json',
  /** 什麼時候刪的；只有在最近刪除裡的課有。 */
  deleted: 'deleted.json',
};
