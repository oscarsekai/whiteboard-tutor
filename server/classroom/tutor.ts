// 換講話的老師。
import { savePreferences } from '../library/preferences.ts';
import { readLessonHead, type LessonWriter } from '../library/store.ts';

/**
 * lesson.json 記目前這位、事件留紀錄，並記成下一堂課的預設。開課時指定的一句話口吻由新選的老師取代。
 * 有沒有這位老師由呼叫的人先確認。
 */
export function saveTutor(dir: string, w: LessonWriter, tutor: string, extra: { clientId?: string } = {}): void {
  savePreferences({ tutor });
  const head = readLessonHead(dir);
  if (head.tutor === tutor && !head.tone) return;
  w.head({ tutor, tone: null });
  w.event({ name: 'tutor_changed', tutor, ...extra });
}
