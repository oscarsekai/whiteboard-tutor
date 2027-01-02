// 動一堂課之前要先查的：終端機是不是在上、老師能不能用、讀不讀得到教材、放不放得下、現在能不能說話。
import type { Room } from './room.ts';
import { sized } from '../lesson-for.ts';
import { FlowProblem } from '../problem.ts';
import { canTakeNow, type Occasion } from '../readable.ts';
import { troubleWith } from '../trouble.ts';
import { answeredUpTo } from '../../library/catch-up.ts';
import { adoptMaterials } from '../../library/adopt.ts';
import { InTerminal } from '../../library/errors.ts';
import type { LessonFiles } from '../../library/index.ts';
import type { LessonWriter } from '../../library/store.ts';
import type { LessonEvent } from '../../teacher/index.ts';
import type { Material } from '../../../shared/lesson.ts';
import { MATERIAL_PROBLEMS, overLimit } from '../../../shared/materials.ts';
import { inTerminal } from '../../../shared/status.ts';

/** 從終端機收下、還沒問過學習者的教材。 */
export const unconfirmedOf = ({ home }: LessonFiles): Material[] =>
  (home?.materials ?? []).filter((m) => home?.unconfirmed.includes(m.id));
/** 這些教材現在算哪一種時機。 */
export const adoptedWhen = (f: LessonFiles): Occasion => (f.blueprint ? 'adopted' : 'adopted_unplanned');

/** 學習者現在能不能說話或匯入教材。 */
export function mustBeOpen({ status, home }: LessonFiles, doing: string): void {
  if (['ready', 'writing'].includes(status) || (status === 'done' && home?.reopened)) return;
  throw new FlowProblem(409, 'bad_status', status === 'done' ? `這堂課上完了，按「再繼續上」就能${doing}` : `現在不能${doing}`);
}

export function openChecks({ library, uploads, teachers, push, state, lessonFor }: Omit<Room, 'runs' | 'queue' | 'slowCheck'>) {
  const terminalProblem = (id: string, e: InTerminal): FlowProblem => {
    push.changed(id); // 網頁上可能還是能上課時的樣子
    return new FlowProblem(409, 'terminal', e.message);
  };
  const blockTerminal = (f: LessonFiles): void => {
    if (inTerminal(f.status)) throw terminalProblem(f.head.id, new InTerminal(f.status));
  };

  return {
    blockTerminal,
    /** 網頁寫入：拿到鎖之後才發現終端機在上課的，說法跟 blockTerminal 一樣。 */
    write: <T>(id: string, act: (w: LessonWriter, now: LessonFiles) => T, takingOver?: LessonFiles['terminal']): Promise<T> =>
      library.write(id, act, takingOver).catch((e) => { throw e instanceof InTerminal ? terminalProblem(id, e) : e; }),
    /** 從網頁動一堂在終端機上過的課：收下在那邊匯入的教材；沒有老師的用預設的。要在 inOrder 裡呼叫，同一份教材才不會收兩次。 */
    async adopt(id: string): Promise<LessonFiles> {
      const f = library.read(id);
      blockTerminal(f);
      const since = f.home?.materialSeq ?? 0;
      const imported = f.events.filter((e) => e.type === 'material' && e.seq > since);
      if (f.home?.teacher && !imported.length) return f;
      const teacher = f.home?.teacher ?? await teachers.defaultTeacher();
      const materials = await adoptMaterials(uploads, f.dir, imported, f.home?.materials ?? []);
      uploads.attach(f.dir, materials.map((m) => m.id));
      // 終端機的老師還沒回應過的網址，重點要補進教案
      const handled = f.home?.handledSeq ?? answeredUpTo(f.events, f.commands);
      const covered = imported.filter((e) => e.seq <= handled).map((e) => e.material?.url);
      const newUrls = materials.flatMap((m) => (m.url && !covered.includes(m.url) ? [m.url] : []));
      state.save(id, (h) => ({ // 沒有繼續上的話，網頁上也看得到老師與教材
        teacher: h.teacher ?? teacher, materials: [...h.materials, ...materials], materialSeq: imported.at(-1)?.seq ?? since,
        newUrls: [...h.newUrls, ...newUrls], unconfirmed: [...h.unconfirmed, ...materials.map((m) => m.id)],
      }));
      return library.read(id);
    },
    async mustHaveTeacher(id: string, f: LessonFiles): Promise<void> {
      const problem = await troubleWith(teachers, f.home?.teacher);
      if (problem) {
        push.changed(id); // 網頁上可能還是能用時的樣子
        throw new FlowProblem(409, 'teacher_unavailable', problem.reason);
      }
      const materials = f.home?.materials ?? [];
      const over = overLimit(materials);
      if (!over) return;
      push.changed(id); // 剛從終端機收下的教材，網頁上還沒列出來
      throw new FlowProblem(409, 'over_limit', `${over}，請移除幾份再繼續`,
        materials.map((m) => ({ id: m.id, name: m.name, reason: m.images ? 'images' : 'chars' })));
    },
    /**
     * 從終端機收下的教材，這位老師有讀不到的就先說是哪幾份，學習者確認了才繼續；問過就不再問。
     * 還沒測過看圖的不再等一次，當成讀不到。
     */
    mustConfirm(id: string, f: LessonFiles, confirmed: boolean): void {
      const fresh = unconfirmedOf(f);
      if (!fresh.length || !f.home?.teacher || !f.blueprint) return; // 還沒有教案的課，備課時會說讀不到、不會硬寫
      const { can, items } = canTakeNow(teachers.abilities(f.home.teacher), fresh, adoptedWhen(f));
      if (can === 'ask' && !confirmed) throw new FlowProblem(409, 'confirm', '這位老師讀不到這些教材', items);
      state.save(id, { unconfirmed: [] });
    },
    /** 下一回合放不放得下：這些教材、還沒回應的話，加上剛說的這句。課堂紀錄會自己縮短，不算。 */
    mustHold(f: LessonFiles, materials: Material[], fields: object): void {
      if (!f.home?.teacher) return;
      const { teacher, handledSeq } = f.home;
      const lesson = { ...lessonFor(f, { teacher, materials: [] }), materials: materials.map(sized) };
      const said: LessonEvent = { seq: Infinity, name: 'learner_said', turn: 0, timestamp: '', ...fields };
      const news = [...f.events.filter((e) => e.seq > handledSeq), said];
      if (teachers.overflow(teacher, lesson, { step: 'turn', news, written: [] })) {
        throw new FlowProblem(400, 'too_long', MATERIAL_PROBLEMS.too_long);
      }
    },
  };
}
export type Checks = ReturnType<typeof openChecks>;
