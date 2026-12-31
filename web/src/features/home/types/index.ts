/** 課程紀錄的一列。note 是哪一天、停在哪裡，about 是目的與上課時間；locked 是正在終端機上課、不能改名和刪除；terminalUrl 有值時課名要連到終端機的白板頁。 */
export interface LessonRow {
  id: string;
  title: string;
  note: string;
  about: string;
  unfinished: boolean;
  locked: boolean;
  terminalUrl: string | null;
}
export interface LessonGroup { name: string; rows: LessonRow[] }
/** 最近刪除的一列。同一個 id 可能先後是不同的課，要連 deletedAt 一起看。 */
export interface DeletedRow { id: string; title: string; note: string; deletedAt: string }
