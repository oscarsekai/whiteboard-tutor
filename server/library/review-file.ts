// 課程資料夾裡的複習包。
import path from 'node:path';
import { writeFileAtomic } from '../files/index.ts';
import { FILES } from './names.ts';

/** 複習包的絕對路徑；不管做了沒。 */
export const reviewFile = (dir: string): string => path.join(dir, FILES.review);

/** 產生或覆寫複習包，回傳絕對路徑；寫不進去時原本的不變。 */
export function saveReview(dir: string, html: string): string {
  writeFileAtomic(reviewFile(dir), html);
  return reviewFile(dir);
}
