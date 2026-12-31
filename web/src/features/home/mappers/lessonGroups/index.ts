import { LESSON_MODES } from '@shared/goals.ts';
import { daysBetween } from '@shared/days.ts';
import type { LessonSummary } from '@shared/lesson.ts';
import { inTerminal } from '@shared/status.ts';
import { FINISHED } from '@/features/home/constants/lessonStatus/index.ts';
import { dayName, RECENT_DAYS } from '@/features/home/domain/dayName/index.ts';
import type { LessonGroup } from '@/features/home/types/index.ts';
import { type Text } from '@/shared/text/index.ts';

function statusText({ status, turns }: LessonSummary, t: Text['home']): string {
  if (status === 'ready') return t.ready(turns);
  if (status === 'interrupted') return t.interrupted(turns);
  if (status === 'writing') return t.writing(turns);
  return t.status[status];
}

/** 目的與上課時間；上不到一分鐘的不寫時間。 */
function aboutText({ mode, minutes }: LessonSummary, t: Text): string {
  const goal = LESSON_MODES.find((m) => m === mode);
  return [goal && t.home.goals[goal].name, minutes > 0 && t.home.minutes(minutes)].filter(Boolean).join(t.teachers.separator);
}

/** 課程分成今天、近 7 天、更早；順序照收到的，沒有課的那一組不列。 */
export function lessonGroups(lessons: LessonSummary[], now: Date, t: Text): LessonGroup[] {
  const groups: LessonGroup[] = [
    { name: t.home.groups.today, rows: [] },
    { name: t.home.groups.recent, rows: [] },
    { name: t.home.groups.earlier, rows: [] },
  ];
  for (const l of lessons) {
    const at = new Date(l.updatedAt);
    const days = daysBetween(at, now);
    const locked = inTerminal(l.status);
    // 今天的那一組不用再寫今天；正在終端機上課的標示同時是連結，不寫日期
    const note = locked || days <= 0 ? statusText(l, t.home) : t.home.onDay(dayName(at, now, t), statusText(l, t.home));
    groups[days <= 0 ? 0 : days <= RECENT_DAYS ? 1 : 2].rows.push({
      id: l.id,
      title: l.title,
      note,
      about: aboutText(l, t),
      unfinished: !FINISHED.includes(l.status),
      locked,
      terminalUrl: l.terminalUrl,
    });
  }
  return groups.filter((g) => g.rows.length);
}
