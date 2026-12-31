// 其他動作：接手、改名、換講話的老師、刪除、看到哪裡、停止、複習包，以及 server 啟動時接回沒寫完的課。
import type { Checks } from './checks.ts';
import type { Room } from './room.ts';
import { FlowProblem } from '../problem.ts';
import { saveTutor } from '../tutor.ts';
import { learnerBlueprint } from '../../library/blueprint.ts';
import { LessonError } from '../../library/errors.ts';
import { reviewFile } from '../../library/review-file.ts';
import { stopServer } from '../../library/terminal.ts';
import { exportReview } from '../../review/review.ts';
import type { Language } from '../../../shared/lesson.ts';
import { lessonTitle } from '../../../shared/title.ts';

export function manageActions({ library, teachers, queue, push, state, runs }: Room, { adopt, blockTerminal }: Checks) {
  const { save, settle } = state;
  /** 停掉正在寫的或拿出佇列，狀態變成停掉之後的樣子。沒在寫時不做事。 */
  async function stop(id: string): Promise<void> {
    if (await queue.halt(id)) settle(id, 'stopped');
  }
  /** 排隊中的繼續排，寫到一半的照停掉之後的狀態處理。 */
  function recoverOne(id: string): void {
    let f;
    try {
      f = library.read(id);
    } catch (e) {
      process.stderr.write(`讀不出這堂課（${id}）：${e instanceof Error ? e.message : e}\n`);
      return; // 列表會顯示有幾堂
    }
    if (!f.home || !['preparing', 'writing', 'closing'].includes(f.home.phase)) return;
    try {
      if (f.home.queued && f.status !== 'terminal') {
        save(id, { writerPid: process.pid });
        runs.schedule(id);
      } else settle(id, 'restarted');
    } catch (e) {
      // 一堂課接不回來，不能讓整個首頁打不開
      process.stderr.write(`重新啟動後接不回這堂課（${id}）：${e instanceof Error ? e.stack : e}\n`);
    }
  }

  return {
    stop,
    /** 停掉終端機那邊的白板 server，之後這堂課歸網頁管。它收尾時會等還在畫的插圖，最久一分半鐘。 */
    takeover(id: string): Promise<void> {
      return queue.inOrder(id, async () => {
        const f = library.read(id);
        if (f.status !== 'terminal') throw new FlowProblem(409, 'not_terminal', '這堂課沒有在終端機上課');
        // 先擋住終端機的寫入再停：等它收尾的時候不會又多寫一回合
        await library.writeAnyway(id, () => save(id, { takenOver: true }));
        try {
          await stopServer(f.dir);
        } catch (e) {
          save(id, { takenOver: false });
          if (e instanceof LessonError) throw new FlowProblem(409, 'still_running', e.message);
          throw e;
        }
        await adopt(id);
        // 在終端機的白板頁都看過了，停在最後
        save(id, { seen: library.read(id).commands.length });
      });
    },
    see(id: string, seen: number): void {
      const f = library.read(id);
      const next = Math.min(seen, f.commands.length);
      // 沒在網頁上過的課沒有紀錄，就是停在最後，不必為了這個建立狀態檔
      if (f.home && next > f.home.seen) library.update(id, (h) => ({ seen: Math.max(h.seen, next) }));
    },
    async rename(id: string, title: string): Promise<void> {
      blockTerminal(library.read(id));
      if (!title.trim()) throw new FlowProblem(400, 'empty_title', '課名不能是空白');
      await library.writeAnyway(id, (w) => w.head({ title: lessonTitle(title) }));
      push.changed(id);
    },
    /** 換這堂課講話的老師，下一回合生效。 */
    async setTutor(id: string, tutor: string): Promise<void> {
      library.tutors.mustExist(tutor);
      const f = library.read(id);
      blockTerminal(f);
      await library.writeAnyway(id, (w) => saveTutor(f.dir, w, tutor));
      push.changed(id);
    },
    /** 試講一句：上課頁用那堂課的 AI 與語言，首頁用預設的 AI 與指定的語言。不寫進課程，也不占同時在寫的名額。 */
    async tryVoice(
      { language, ...voice }: { name: string; how: string; language: Language }, lessonId: string | null, signal: AbortSignal,
    ): Promise<string> {
      const lesson = lessonId === null ? null : library.read(lessonId);
      const teacher = lesson?.home?.teacher ?? await teachers.defaultTeacher();
      return teachers.tryVoice({ ...voice, language: lesson?.head.language ?? language }, teacher, signal);
    },
    trash(id: string): Promise<void> {
      return queue.inOrder(id, async () => {
        blockTerminal(library.read(id));
        await stop(id);
        push.stopPictures(id);
        library.trash(id);
        push.dismiss(id);
      });
    },
    /** 給學習者看的教案；還沒寫好時 null。 */
    blueprint(id: string): string | null {
      const { dir, home } = library.read(id);
      return learnerBlueprint(dir, { reopened: home?.reopened });
    },
    /** 複習包的檔案。上完的課照現在的內容重做一份；再繼續上之後，到下次收尾前都是上一次的。 */
    async review(id: string): Promise<string> {
      const before = library.read(id);
      if (before.status === 'done') {
        push.resumePictures(before); // 重開之後可能沒有打開過這堂課
        await push.pictures(id).settled();
      }
      const f = library.read(id); // 等插圖的時候可能又繼續上了
      if (f.status === 'done') return exportReview(f.dir);
      if (!library.summary(id).hasReview) throw new FlowProblem(409, 'no_review', '這堂課還沒上完，沒有複習包');
      return reviewFile(f.dir);
    },
    /** server 啟動時接回每一堂沒寫完的課。 */
    recover(): void {
      for (const id of library.ids()) recoverOne(id);
    },
  };
}
