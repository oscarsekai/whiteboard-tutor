import { daysBetween } from '@lib/shared/days.ts';
import type { Text } from '@/shared/text/index.ts';

/** 這幾天算「近 7 天」。 */
export const RECENT_DAYS = 7;

/** 照日曆說是哪一天：今天、昨天、幾天前，更早的寫日期，不是今年的加上年份。 */
export function dayName(at: Date, now: Date, { days: t }: Text): string {
  const days = daysBetween(at, now);
  if (days <= 0) return t.today;
  if (days === 1) return t.yesterday;
  if (days <= RECENT_DAYS) return t.ago(days);
  return t.date(at, at.getFullYear() !== now.getFullYear());
}
