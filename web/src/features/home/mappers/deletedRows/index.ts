import type { LessonSummary } from '@shared/lesson.ts';
import { dayName } from '@/features/home/domain/dayName/index.ts';
import type { DeletedRow } from '@/features/home/types/index.ts';
import type { Text } from '@/shared/text/index.ts';

/** 最近刪除的課，順序照收到的；note 是哪一天刪的。 */
export const deletedRows = (lessons: LessonSummary[], now: Date, t: Text): DeletedRow[] =>
  lessons.flatMap((l) =>
    l.deletedAt
      ? [{ id: l.id, title: l.title, note: t.home.deletedOn(dayName(new Date(l.deletedAt), now, t)), deletedAt: l.deletedAt }]
      : [],
  );
