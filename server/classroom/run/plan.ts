// 寫教案或補教案：不合格就說缺什麼，請老師重寫。
import type { Job, TeacherEvent } from '../../teacher/index.ts';
import { checkBlueprint, isPlanTitle, sourceLines, withoutPreface } from '../../../shared/board/blueprint.ts';
import type { Language } from '../../../shared/lesson.ts';
import { pageKey, urlsIn } from '../../../shared/urls.ts';

/** 不合格最多再寫幾次。 */
const PLAN_FIXES = 2;

/** sources：列在教案裡、也真的查過的網址。 */
export interface Plan { text: string; sources: string[] }

export interface PlanOptions {
  first: Job;
  language: Language;
  /** 叫老師做一步。 */
  work(job: Job, on: (e: TeacherEvent) => void): Promise<void>;
  /** 教案的標題出現了：不再是看教材、查資料。 */
  onTitle?(): void;
  /** 之前查過的網址，還列在新教案裡的照樣算數。 */
  known: string[];
}

export async function writePlan({ first, language, work, onTitle, known }: PlanOptions): Promise<{ plan: Plan } | { problems: string[] }> {
  const visited = new Set(known.map(pageKey));
  let job = first;
  let problems: string[] = [];
  for (let n = 0; n <= PLAN_FIXES; n++) {
    let text = '';
    let started = false;
    await work(job, (e) => {
      if (e.type === 'web') for (const u of e.urls) visited.add(pageKey(u));
      if (e.type !== 'text') return;
      text += e.text;
      if (!started && text.split('\n').some((l) => isPlanTitle(l, language))) {
        started = true;
        onTitle?.();
      }
    });
    // 有的 AI 查資料前一定會先說一句要做什麼，為了那句退回重寫會多花一倍時間
    const plan = `${withoutPreface(text.split('\n').filter((l) => !l.trim().startsWith('```')).join('\n')).trim()}\n`;
    problems = checkBlueprint(plan, language);
    if (!problems.length) {
      const listed = urlsIn(sourceLines(plan, language).join('\n'));
      const keys = listed.map(pageKey);
      return { plan: { text: plan, sources: listed.filter((_, i) => visited.has(keys[i]) && keys.indexOf(keys[i]) === i) } };
    }
    job = { step: 'plan', previous: { text: plan, problems } };
  }
  return { problems };
}
