// 給學習者看的教案。
import path from 'node:path';
import { answersHidden, withoutAnswers } from '../../shared/board/blueprint.ts';
import { lessonLanguage } from '../../shared/rules.ts';
import type { SavedHead } from '../../shared/schemas/lesson.ts';
import type { LessonEvent } from '../../shared/schemas/records.ts';
import { readHome } from './home-record.ts';
import { readBlueprint, readEvents, readLessonHead } from './store.ts';

/** 這堂課附上的教材叫什麼：首頁附的、上課中匯入的，和終端機開課時給的檔案。 */
function materialNames(dir: string, head: SavedHead, events: LessonEvent[]): string[] {
  const given = (head.sources ?? []).flatMap((s) => [s, path.basename(s)]);
  const imported = events.flatMap((e) => e.material?.name ?? []);
  return [...(readHome(dir)?.materials ?? []).map((m) => m.name), ...given, ...imported].map((n) => n.trim()).filter(Boolean);
}

/**
 * 還沒寫好時 null。下課前，解題課沒有解答，準備考試的課只有目標和來源；老師那邊要用 readBlueprint 讀完整的。
 * reopened：在網頁按了「再繼續上」、還沒發問，課堂紀錄上仍是下課。
 */
export function learnerBlueprint(dir: string, { reopened = false } = {}): string | null {
  const text = readBlueprint(dir);
  if (text === null) return null;
  const head = readLessonHead(dir);
  const events = readEvents(dir);
  if (!answersHidden(head.mode, events, reopened)) return text;
  return withoutAnswers(text, head.mode, lessonLanguage(head), materialNames(dir, head, events));
}
