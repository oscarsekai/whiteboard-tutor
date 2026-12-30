/** 瀏覽器不給存（停用、空間滿）時丟的是 DOMException：當作沒記住，不擋上課；其他錯誤照樣丟出。 */
function ignoreRefusal(e: unknown): void {
  if (!(e instanceof DOMException)) throw e;
}

const RECORDS_KEY = 'whiteboard-tutor:records-open';

/** 上次在寬螢幕把課程紀錄打開還是收起；沒選過或瀏覽器不給讀時 null。副作用：讀 localStorage。 */
export function readRecordsOpen(): boolean | null {
  try {
    const saved = localStorage.getItem(RECORDS_KEY);
    return saved === '1' ? true : saved === '0' ? false : null;
  } catch (e) {
    ignoreRefusal(e);
    return null;
  }
}

/** 記住這次的選擇；瀏覽器不給存時只是下次不記得。副作用：寫 localStorage。 */
export function writeRecordsOpen(open: boolean): void {
  try {
    localStorage.setItem(RECORDS_KEY, open ? '1' : '0');
  } catch (e) {
    ignoreRefusal(e);
  }
}
