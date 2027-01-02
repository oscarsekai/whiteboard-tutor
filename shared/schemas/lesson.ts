// 課程資料（lesson.json）。只檢查程式會用到的欄位，不認得的放行。
import { z } from 'zod';

/** 整個檔；不是必要的欄位舊課可能沒有。 */
export const savedHead = z.looseObject({
  title: z.string(),
  mode: z.string(),
  createdAt: z.string().refine((t) => !Number.isNaN(Date.parse(t)), '不是時間'),
  /** 老師編號；還不能選老師時開的課沒有，由預設的老師講。 */
  tutor: z.string().optional(),
  /** 學習者開課時打的整段話。 */
  input: z.string().nullish(),
  /** 終端機開課時指定的一句話口吻。 */
  tone: z.string().nullish(),
  /** 開課時補充問題的答案；沒選、終端機開的課沒有。 */
  detail: z.string().nullish(),
  /** 開課時的語言，之後不變；沒有的是中文。 */
  language: z.string().nullish(),
  /** 終端機開課時給的教材：網址或完整路徑。 */
  sources: z.array(z.string()).nullish(),
});
/** 課程資料，型別從上面的格式產生。 */
export type SavedHead = z.infer<typeof savedHead>;

/** 刪除時間（deleted.json）；只有在最近刪除裡的課有。 */
export const savedDeletion = z.looseObject({ at: z.unknown().optional() }).transform(({ at }) => String(at));
