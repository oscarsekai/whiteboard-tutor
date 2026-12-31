// 上課流程：備課、收事件、叫老師、下課收尾。
// 課程資料夾是唯一正本：每一步先存檔再通知，server 隨時被關掉都接得回來。這裡只把各塊接起來。
import { changeTeacherAction } from './actions/change-teacher.ts';
import { openChecks } from './actions/checks.ts';
import { manageActions } from './actions/manage.ts';
import { materialActions } from './actions/materials.ts';
import type { Room } from './actions/room.ts';
import { openRuns, type Runs } from './actions/runs.ts';
import { sayActions } from './actions/say.ts';
import { startAction } from './actions/start.ts';
import { openState } from './actions/state.ts';
import { openLessonFor } from './lesson-for.ts';
import { openPush } from './push.ts';
import { openQueue } from './queue.ts';
import type { Times } from './settings.ts';
import { openSlowCheck } from './slow-check.ts';
import type { Library } from '../library/index.ts';
import type { Uploads } from '../library/uploads.ts';
import type { Reviews } from '../review/review.ts';
import type { Teachers } from '../teacher/index.ts';

export { FlowProblem } from './problem.ts';

export interface ClassroomOptions { library: Library; uploads: Uploads; reviews: Reviews; teachers: Teachers; times: Times }

export function openClassroom({ library, uploads, reviews, teachers, times }: ClassroomOptions) {
  /** 首頁關掉時，不等換老師途中的看圖測試做完。 */
  const shutdown = new AbortController();
  // 排隊、推送、執行互相要用到，所以用函式晚一點再找
  const queue = openQueue({
    run: (id) => runs.run(id), stop: (id) => runs.get(id)?.stop(), ended: (id) => runs.ended(id), changed: (id) => push.changed(id),
  });
  const push = openPush({
    library, teachers, live: { queue, progress: (id) => runs.get(id)?.progress, unsaved: (id) => runs.unsaved(id) },
    opening: (id) => state.opened(id),
  });
  const state = openState({ library, push, reviews });
  const lessonFor = openLessonFor(library, teachers);
  const runs: Runs = openRuns({ library, teachers, times, queue, push, state, lessonFor });
  const slowCheck = openSlowCheck({ teachers, inOrder: queue.inOrder, closing: shutdown.signal });
  const room: Room = { library, uploads, reviews, teachers, queue, push, state, runs, slowCheck, lessonFor };
  const checks = openChecks(room);
  const manage = manageActions(room, checks);

  return {
    view: push.view,
    subscribe: push.subscribe,
    /** 這堂課的插圖檔；不在清單裡時 null。 */
    asset: (id: string, name: string) => push.pictures(id).find(name),
    /** 老師設定改過了：開著的課重新說一次老師能不能用、看不看得懂圖。 */
    teachersChanged: push.allChanged,
    start: startAction(room),
    setTeacher: changeTeacherAction(room, checks),
    ...sayActions(room, checks),
    ...materialActions(room, checks),
    ...manage,
    /** server 要關了：停掉所有老師，狀態留給下次啟動。 */
    async close(): Promise<void> {
      queue.close();
      push.close();
      shutdown.abort();
      await Promise.all(queue.running().map(manage.stop));
    },
  };
}
export type Classroom = ReturnType<typeof openClassroom>;
