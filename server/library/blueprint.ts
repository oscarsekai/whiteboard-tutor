// 課程資料夾裡的教案：讀、寫，以及給學習者看的那一份。
import path from 'node:path';
import { checkBlueprint, answersHidden, withoutAnswers } from '../../shared/board/blueprint.ts';
import { lessonLanguage } from '../../shared/rules.ts';
import { readHome } from './home-record.ts';
import { FILES, LessonError, readBlueprint, readEvents, readLessonHead, writeFileAtomic } from './store.mjs';

/** 這堂課附上的教材叫什麼：首頁附的、上課中匯入的，和終端機開課時給的檔案。 */
function materialNames(dir: string): string[] {
  const given = (readLessonHead(dir).sources ?? []).flatMap((s: string) => [s, path.basename(s)]);
  const imported = readEvents(dir).map((e: { material?: { name?: unknown } }) => e.material?.name);
  return [...(readHome(dir)?.materials ?? []).map((m) => m.name), ...given, ...imported]
    .filter((n) => typeof n === 'string').map((n) => n.trim()).filter(Boolean);
}

/**
 * 給學習者看的教案；還沒寫好時 null。下課前，解題課沒有解答，準備考試的課只有目標和來源；老師那邊要用 readBlueprint 讀完整的。
 * reopened：在網頁按了「再繼續上」、還沒發問，課堂紀錄上仍是下課。
 */
export function learnerBlueprint(dir: string, { reopened = false } = {}): string | null {
  const text = readBlueprint(dir);
  if (text === null) return null;
  const head = readLessonHead(dir);
  if (!answersHidden(head.mode, readEvents(dir), reopened)) return text;
  return withoutAnswers(text, head.mode, lessonLanguage(head), materialNames(dir));
}

/** `plan`：合格才寫入；驗證失敗或寫到一半失敗時原檔不變。 */
export function writeBlueprint(dir: string, text: string): void {
  const problems = checkBlueprint(text, lessonLanguage(readLessonHead(dir)));
  if (problems.length) throw new LessonError(`教案不合格：\n- ${problems.join('\n- ')}`);
  writeFileAtomic(path.join(dir, FILES.blueprint), text);
}
