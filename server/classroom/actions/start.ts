// 開課。
import type { Room } from './room.ts';
import { sized } from '../lesson-for.ts';
import { FlowProblem } from '../problem.ts';
import { canTake, withoutWaiting } from '../readable.ts';
import type { LessonForTeacher } from '../../teacher/index.ts';
import type { Language, LessonTeacher, Material } from '../../../shared/lesson.ts';
import { overLimit } from '../../../shared/materials.ts';
import { DEFAULT_TUTOR } from '../../../shared/rules.ts';
import { lessonTitle } from '../../../shared/title.ts';

/** 開課前檢查教材放不放得下時，替還沒寫的教案留的字數。英文算字母，同樣的意思大約是中文的三倍。 */
const PLAN_ROOM: Record<Language, number> = { 'zh-Hant': 3000, en: 9000 };
/** 收教材時，替學習者之後問的話留的字數。 */
export const QUESTION_ROOM = 1000;

export interface NewLesson { topic: string; mode: string; detail?: string; tutor: string | null; materialIds: string[]; language: Language }

export function startAction({ library, uploads, teachers, runs, slowCheck }: Room) {
  const materialGone = (items: { id: string; name: string }[]): FlowProblem =>
    new FlowProblem(400, 'material_gone', '有教材已經過期或刪除，請重新附上', items.map(({ id, name }) => ({ id, name, reason: 'gone' })));

  /** 教材加上還沒寫的教案，這位老師收不收得下。 */
  function mustFit(teacher: LessonTeacher, title: string, topic: string, o: NewLesson, materials: Material[]): void {
    const lesson: LessonForTeacher = {
      title, language: o.language, input: topic || null, mode: o.mode, detail: o.detail ?? null, daysSinceOpened: 0,
      tutor: o.tutor ?? DEFAULT_TUTOR, ownTutor: o.tutor === null ? null : library.tutors.voice(o.tutor), tone: null,
      blueprint: materials.length ? '字'.repeat(PLAN_ROOM[o.language] + QUESTION_ROOM) : null, commands: [], events: [],
      materials: materials.map(sized),
    };
    const over = teachers.overflow(teacher, lesson, { step: 'turn', news: [], written: [] });
    if (!over) return;
    const biggest = materials.toSorted((a, b) => b.chars - a.chars).at(0);
    throw new FlowProblem(400, 'too_long', `教材比這個老師能收的長度多了約 ${over} 字，請換小一點的，或換一個老師`,
      biggest ? [{ id: biggest.id, name: biggest.name, reason: 'too_long' }] : undefined);
  }

  return async function start(o: NewLesson): Promise<string> {
    const topic = o.topic.trim();
    const wanted = [...new Set(o.materialIds)];
    const materials = wanted.map((id) => uploads.get(id));
    const gone = wanted.filter((_, i) => !materials[i]);
    if (gone.length) throw materialGone(gone.map((id) => ({ id, name: '' })));
    const found = materials.filter((m) => m !== null);
    if (!topic && !found.length) throw new FlowProblem(400, 'empty', '請輸入想學的東西，或附上教材');
    const overMany = overLimit(found);
    if (overMany) throw new FlowProblem(400, 'over_limit', overMany);
    const teacher = await teachers.defaultTeacher();
    if (!teacher) throw new FlowProblem(409, 'no_teacher', '這台電腦上還沒有可以用的老師，請先設定');
    await slowCheck.beforeLesson(teacher, found, 'start');
    const { can, items } = canTake(withoutWaiting(teachers.abilities(teacher)), found, 'start');
    if (can === 'no') throw new FlowProblem(400, 'unreadable_by_teacher', '目前的老師讀不到這些教材', items);
    // 測的時候可能過期，或被另一個分頁拿去開課了
    const lost = found.filter((m) => !uploads.get(m.id));
    if (lost.length) throw materialGone(lost);
    const title = lessonTitle((topic || found[0].name).split('\n')[0]);
    mustFit(teacher, title, topic, o, found);
    const id = library.create({
      title, mode: o.mode, detail: o.detail ?? null, input: topic || null, tutor: o.tutor, language: o.language, teacher, materials: found,
      ready: (dir) => uploads.attach(dir, found.map((m) => m.id)),
    });
    runs.schedule(id);
    return id;
  };
}
