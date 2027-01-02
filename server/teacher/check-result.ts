// 看懂一次測試的結果：哪一項沒過、為什麼、看圖那一項算不算數。
import type { CheckItem, CheckRecord } from '../../shared/schemas/teacher-sources.ts';
import { outsideReason, type OutsideReason } from '../../shared/teacher-options.ts';

const visionOf = (record: CheckRecord): CheckItem | undefined => record.items.find((i) => i.id === 'vision' && !i.ok);
/** 第一項沒過的；看不懂圖不算。啟動排在最前面，通常有更具體的原因（沒登入、額度用完）。 */
export const firstFailed = (record: CheckRecord): CheckItem | undefined => record.items.find((i) => !i.ok && i.id !== 'vision');
/** 是因為沒登入、額度、模型、連線的哪一種；看不出來時 null。 */
export const whyFailed = (record: CheckRecord): OutsideReason | null => outsideReason((firstFailed(record) ?? visionOf(record))?.code);

/**
 * 看不看得懂圖；null 是還不知道，要再測。沒通過的不算數；只有看圖那一項因為沒登入、額度、連線沒測成的也不算，處理好就會變。
 * 看圖時說模型不能用的，是這個模型不收圖片。
 */
export function seesImages(record: CheckRecord | null): boolean | null {
  if (!record?.ok) return null;
  const why = outsideReason(visionOf(record)?.code);
  return why && why !== 'model' ? null : record.images;
}
