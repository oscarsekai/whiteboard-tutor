// 換這堂課的 AI。只換這一堂，下一次呼叫生效；正在寫的那一回合由原本的寫完。
import type { Checks } from './checks.ts';
import type { Room } from './room.ts';
import { sameTeacher } from './runs.ts';
import { fail } from './state.ts';
import { FlowProblem } from '../problem.ts';
import { canTake, canTakeNow, type Occasion } from '../readable.ts';
import type { HomeRecord, LessonFiles } from '../../library/index.ts';
import { whyFailed } from '../../teacher/index.ts';
import type { LessonTeacher, TeacherChoice } from '../../../shared/lesson.ts';

const changeWhen = (f: LessonFiles): Occasion => (f.blueprint ? 'change' : 'change_unplanned');

export function changeTeacherAction({ teachers, state, slowCheck, lessonFor }: Room, { adopt }: Checks) {
  return async function setTeacher(id: string, choice: TeacherChoice, confirmed: boolean): Promise<void> {
    async function usable(): Promise<LessonTeacher> {
      const chosen = teachers.choose(choice);
      const problem = await teachers.problem(chosen);
      if (!chosen || problem) throw new FlowProblem(409, 'teacher_unavailable', problem?.reason ?? '');
      return chosen;
    }
    async function changeable(): Promise<{ f: LessonFiles; home: HomeRecord }> {
      const f = await adopt(id);
      if (['preparing', 'closing'].includes(f.status) || !f.home) {
        throw new FlowProblem(409, 'bad_status', '老師正在備課或收尾，等它寫完再換');
      }
      return { f, home: f.home };
    }

    /** 上次是沒登入、額度這類原因沒測成，這次又要看它懂不懂圖：可能處理好了，重測一次。 */
    function retestable(chosen: LessonTeacher, f: LessonFiles, home: HomeRecord): boolean {
      const record = teachers.checked(chosen);
      return record !== null && whyFailed(record) !== null
        && canTake(teachers.abilities(chosen), home.materials, changeWhen(f)).can === 'check_first';
    }

    return slowCheck.during(id, {
      first: changeable,
      async wait({ f, home }, test) {
        const chosen = teachers.choose(choice);
        // 現在用的那個沒通過時，下一次叫它之前會再測，不用擋
        const failed = chosen && !sameTeacher(chosen, home.teacher) ? teachers.failure(chosen) : null;
        if (chosen && failed && !retestable(chosen, f, home)) throw new FlowProblem(409, 'check_failed', `這個模型測過沒有通過：${failed}`);
        await test(await usable(), home.materials, changeWhen(f));
      },
      async then({ home: before }) {
        const { f, home } = await changeable();
        const teacher = await usable(); // 測的途中可能刪掉了
        if (sameTeacher(home.teacher, teacher)) return;
        if (!sameTeacher(home.teacher, before.teacher)) throw new FlowProblem(409, 'changed_elsewhere', '這堂課剛才已經換過老師了');
        const { can, items } = canTakeNow(teachers.abilities(teacher), home.materials, changeWhen(f));
        if (can === 'no') throw new FlowProblem(409, 'unreadable_by_teacher', '教案還沒寫好，不能換成讀不到教材的老師', items);
        const lesson = { ...lessonFor(f, { materials: home.materials, teacher }), commands: [], events: [] };
        const over = teachers.overflow(teacher, lesson, { step: 'turn', news: [], written: [] });
        if (over) throw new FlowProblem(409, 'too_long', `教材與教案比這個老師能收的長度多了約 ${over} 字，不能換`);
        if (can === 'ask' && !confirmed) throw new FlowProblem(409, 'confirm', '新的老師讀不到這些教材', items);
        // 上次停下來是原本那位的原因；只差複習包沒做成的，重試時不會叫老師
        const stale = home.error && home.error.code !== 'review_failed';
        state.save(id, { teacher, unconfirmed: [], ...(stale ? { error: fail('teacher_changed') } : {}) });
      },
    });
  };
}
