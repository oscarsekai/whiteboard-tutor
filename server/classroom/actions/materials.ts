// 附教材、移除教材：還沒開課的，與上課中的。
import type { Checks } from './checks.ts';
import { adoptedWhen, mustBeOpen, unconfirmedOf } from './checks.ts';
import type { Room } from './room.ts';
import { sameTeacher } from './runs.ts';
import { recordWith } from './say.ts';
import { QUESTION_ROOM } from './start.ts';
import { answerTo } from '../messages.ts';
import { FlowProblem } from '../problem.ts';
import { canTake, withoutWaiting } from '../readable.ts';
import type { TestVision } from '../slow-check.ts';
import type { LessonFiles } from '../../library/index.ts';
import type { LessonWriter } from '../../library/store.ts';
import type { LessonTeacher, Material, NewMaterial } from '../../../shared/lesson.ts';
import { overLimit } from '../../../shared/materials.ts';
import { nonEmpty } from '../../../shared/rules.ts';
import { usingMaterials } from '../../../shared/status.ts';

export function materialActions(room: Room, checks: Checks) {
  const { uploads, teachers, queue, state, runs, slowCheck } = room;
  const { adopt, mustConfirm, mustHaveTeacher, mustHold, write } = checks;
  const record = recordWith(room);

  const store = (input: NewMaterial): Promise<Material> | Material =>
    (input.kind === 'url' ? uploads.addUrl(input.url) : uploads.addFile(input.name, Buffer.from(input.data, 'base64')));
  /** 這位老師讀不到這份剛附上的教材時丟錯。沒測過看圖的用 test 先測，最久幾分鐘。 */
  async function mustRead(teacher: LessonTeacher, material: Material, test: TestVision): Promise<void> {
    await test(teacher, [material], 'attach');
    const { can, items } = canTake(withoutWaiting(teachers.abilities(teacher)), [material], 'attach');
    if (can === 'no') throw new FlowProblem(400, 'unreadable_by_teacher', '目前的老師讀不到這份教材', items);
  }

  /** 記成學習者訊息，連同這份教材存進課程。在網頁寫入裡呼叫。 */
  function take(w: LessonWriter, f: LessonFiles, material: Material, input: NewMaterial): void {
    const text = input.text ?? '';
    mustBeOpen(f, '匯入教材');
    // 教材可能從另一個分頁又多了幾份，所以寫入前再問一次放不放得下
    const all = [...f.home?.materials ?? [], material];
    const over = overLimit(all);
    if (over) throw new FlowProblem(400, 'over_limit', over);
    mustHold(f, all, { text: text + '字'.repeat(QUESTION_ROOM) });
    uploads.attach(f.dir, [material.id]);
    const said = nonEmpty(text) ? answerTo(input.forTurn, f.commands, f.events) : {};
    const { url, name } = material;
    const about = url ? { kind: 'url', name, url } : { kind: 'file', name };
    record(w, f, { name: 'learner_said', type: 'material', text, ...said, material: about },
      (h) => ({ materials: [...h.materials, material], newUrls: url ? [...h.newUrls, url] : h.newUrls }));
  }

  return {
    /**
     * 附上教材，讀好存起來。預設的老師讀不到時不收；沒有老師、它現在不能用時先收下，開課時再說。
     * signal 中止代表檢查到一半就移除，檔案立刻刪除。
     */
    async attach(input: NewMaterial, signal: AbortSignal): Promise<Material> {
      const material = await store(input);
      const drop = () => { uploads.remove(material.id); };
      if (signal.aborted) drop();
      signal.addEventListener('abort', drop);
      try {
        const teacher = await teachers.defaultTeacher();
        if (teacher) await mustRead(teacher, material, slowCheck.beforeLesson);
      } catch (e) {
        if (e instanceof FlowProblem && e.status === 409) return material;
        drop();
        throw e;
      } finally {
        signal.removeEventListener('abort', drop);
      }
      return material;
    },
    /** 移除還沒開課的教材；沒有這份時 false。 */
    detach: (materialId: string): boolean => uploads.remove(materialId),
    /** 上課中匯入教材：記成學習者訊息，下一回合老師就收得到。沒收下時檔案也不留。 */
    async addMaterial(id: string, input: NewMaterial, confirmed = false): Promise<Material> {
      /** 存好的那一份，沒收下時要刪掉。 */
      const stored: Material[] = [];
      const check = async (): Promise<LessonFiles> => {
        const f = await adopt(id);
        await mustHaveTeacher(id, f);
        mustBeOpen(f, '匯入教材');
        return f;
      };
      try {
        return await slowCheck.during(id, {
          first: check,
          async wait(before, test) {
            const teacher = before.home?.teacher;
            if (teacher) await test(teacher, unconfirmedOf(before), adoptedWhen(before));
            const material = await store(input);
            stored.push(material);
            if (teacher) await mustRead(teacher, material, test);
            return material;
          },
          async then(before, material) {
            const latest = await check();
            mustConfirm(id, latest, confirmed);
            const now = latest.home?.teacher;
            // 測的時候換過老師
            if (now && !sameTeacher(now, before.home?.teacher ?? null)) await mustRead(now, material, slowCheck.againInOrder);
            await write(id, (w, f) => take(w, f, material, input));
            runs.wake(id);
            return material;
          },
        });
      } catch (e) {
        for (const m of stored) uploads.remove(m.id); // 已經搬進課程資料夾的不受影響
        throw e;
      }
    },
    /** 移除這堂課的一份教材；沒有這份時 false。老師正在用時不能移除。 */
    removeMaterial(lessonId: string, materialId: string): Promise<boolean> {
      return queue.inOrder(lessonId, async () => {
        const f = await adopt(lessonId);
        const held = f.home?.materials.find((m) => m.id === materialId);
        if (!held) return false;
        if (usingMaterials(f.status)) throw new FlowProblem(409, 'bad_status', '老師正在用這份教材，等它寫完再移除');
        state.save(lessonId, (h) => ({
          materials: h.materials.filter((m) => m.id !== materialId), newUrls: h.newUrls.filter((u) => u !== held.url),
        }));
        uploads.detach(f.dir, materialId);
        return true;
      });
    },
  };
}
