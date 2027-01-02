// 要等幾分鐘的檢查：測 AI 看不看得懂圖。上課中一律走 during，順序在這裡保證：
// 排隊內先查 → 排隊外等 → 回到排隊內再查一次才寫入。放在排隊裡等，會擋住學習者發問與結束；
// 唯一的例外是 againInOrder。
import { seesImages, whyFailed, type Teachers } from '../teacher/index.ts';
import type { LessonTeacher, Material } from '../../shared/lesson.ts';
import type { CheckRecord } from '../../shared/schemas/teacher-sources.ts';
import { checkProblem, type CheckCode } from '../../shared/teacher-options.ts';
import { FlowProblem } from './problem.ts';
import type { Queue } from './queue.ts';
import { canTake, type Occasion } from './readable.ts';

/** 有圖片、又還沒測過看不看得懂圖時當場測；沒通過時丟出真正的原因。 */
export type TestVision = (teacher: LessonTeacher, materials: Material[], when: Occasion) => Promise<void>;

export interface During<Before, Waited, Result> {
  /** 排隊內先查：現在能不能做這件事。 */
  first(): Promise<Before>;
  /** 排隊外等。只有這裡拿得到要等幾分鐘的檢查。 */
  wait(before: Before, test: TestVision): Promise<Waited>;
  /** 回到排隊內：狀況可能變了，重新查過才寫入。 */
  then(before: Before, waited: Waited): Promise<Result>;
}

export interface SlowCheckOptions {
  teachers: Pick<Teachers, 'abilities' | 'check' | 'label' | 'problem'>;
  inOrder: Queue['inOrder'];
  /** 首頁要關了，不等測完。 */
  closing: AbortSignal;
}

/** 沒測成：認得出原因時說原因，說法跟老師設定的測試一樣。程式或服務自己說的話不放進來，裡面可能有 key。 */
function visionProblem(teachers: Pick<Teachers, 'label'>, teacher: LessonTeacher, record: CheckRecord): FlowProblem {
  const why = whyFailed(record);
  if (!why) return new FlowProblem(409, 'check_failed', '檢查老師時沒有通過，還不知道它看不看得懂圖');
  const kind = teachers.label(teacher).kind ?? 'agent';
  const code: CheckCode = `${kind === 'api' ? 'api' : 'agent'}_${why}`;
  return new FlowProblem(409, code, checkProblem(kind, why));
}

export function openSlowCheck({ teachers, inOrder, closing }: SlowCheckOptions) {
  const testVision: TestVision = async (teacher, materials, when) => {
    while (canTake(teachers.abilities(teacher), materials, when).can === 'check_first' && !closing.aborted) {
      const record = await teachers.check(teacher, closing);
      if (!record || seesImages(record) !== null) continue;
      // 程式不在了、沒登入、額度用完也會看不到圖：說真正的原因，不說它讀不到圖片
      const problem = await teachers.problem(teacher);
      if (problem) throw new FlowProblem(409, 'teacher_unavailable', problem.reason);
      throw visionProblem(teachers, teacher, record);
    }
  };
  return {
    /** 課還不存在，沒有要排的隊：直接先測。 */
    beforeLesson: testVision,
    /** 上課中附教材，等的時候換成了另一位 AI：在排隊內再測一次，這時按結束要等它測完。 */
    againInOrder: testVision,
    async during<B, W, R>(id: string, { first, wait, then }: During<B, W, R>): Promise<R> {
      const before = await inOrder(id, first);
      const waited = await wait(before, testVision);
      return inOrder(id, () => then(before, waited));
    },
  };
}
export type SlowCheck = ReturnType<typeof openSlowCheck>;
