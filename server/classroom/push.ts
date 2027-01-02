// 推送：開著的網頁看到的課程狀態、新的指令、插圖狀態。推到哪裡了只記在這裡。
import type { Library, LessonFiles } from '../library/index.ts';
import type { Teachers } from '../teacher/index.ts';
import type { BoardCommand, LessonView, SourceTrouble, Update } from '../../shared/lesson.ts';
import { inTerminal } from '../../shared/status.ts';
import { createIllustrator, type Illustrator } from './illustrate.ts';
import { openSnapshot, type Live } from './snapshot.ts';
import { troubleWith } from './trouble.ts';

/** 多久看一次開著的課有沒有被終端機那邊改動。 */
const WATCH_MS = 1000;

export interface PushOptions {
  library: Library;
  teachers: Teachers;
  live: Live;
  /** 沒有別的頁面開著、從頭打開這堂課時，在讀出內容之前叫一次。 */
  opening(id: string): void;
}

const markOf = (f: LessonFiles): string => [f.status, f.events.length, f.commands.length].join();

export function openPush({ library, teachers, live, opening }: PushOptions) {
  const listeners = new Map<string, Set<(u: Update) => void>>();
  const illustrators = new Map<string, Illustrator>();
  /** 開著的課推到哪裡了；mark 是當時的樣子。 */
  const pushed = new Map<string, { mark: string; total: number }>();
  const snapshot = openSnapshot({ library, teachers, live });

  const tell = (id: string, u: Update): void => {
    for (const fn of listeners.get(id) ?? []) fn(u);
  };
  /** 這堂課的老師現在能不能用；要查作業系統，所以跟下面同步的部分分開。 */
  async function teacherProblem(id: string): Promise<SourceTrouble | null> {
    const teacher = library.read(id).home?.teacher ?? await teachers.defaultTeacher(); // 沒在網頁上過的課沒有紀錄，接著上時用預設的
    return (await troubleWith(teachers, teacher))?.code ?? null;
  }
  const view = async (id: string): Promise<LessonView> => snapshot(id, await teacherProblem(id));
  /** 還沒推出去的指令。自己的老師寫的存檔時就推了，會剩下的是終端機那邊寫的。 */
  function sendNew(id: string, commands: BoardCommand[]): void {
    const sent = pushed.get(id);
    if (!sent) return;
    commands.slice(sent.total).forEach((command, i) => tell(id, { type: 'command', index: sent.total + i + 1, command }));
    sent.total = Math.max(sent.total, commands.length);
  }
  /** 課程狀態變了：推給開著的頁面。狀態是現在讀的，可能比每秒看一次的還新，所以先補上它依據的指令（後讀，只會更多）。 */
  const changed = (id: string): void => {
    if (!listeners.get(id)?.size) return;
    void view(id).then((lesson) => ({ lesson, commands: library.read(id).commands })).then(({ lesson, commands }) => {
      sendNew(id, commands);
      tell(id, { type: 'state', lesson });
    }, () => {});
  };
  /** 這堂課不在了：告訴開著的頁面，之後不再推給它們。移回來再打開的頁面是新的，不跟舊的混在一起。 */
  const dismiss = (id: string): void => {
    tell(id, { type: 'gone' });
    listeners.delete(id);
    pushed.delete(id);
  };
  const pictures = (id: string): Illustrator => {
    const found = illustrators.get(id);
    if (found) {
      found.reload();
      return found;
    }
    const made = createIllustrator(library.dirOf(id), (key, entry) => tell(id, { type: 'asset', key, entry }));
    illustrators.set(id, made);
    return made;
  };
  /** 上次畫到一半就被關掉的插圖重畫；不然會一直停在「正在畫」。終端機那邊的白板 server 還在時由它畫。 */
  function resumePictures(f: LessonFiles): void {
    if (inTerminal(f.status)) return;
    const drawing = pictures(f.head.id);
    for (const c of f.commands) drawing.see(c); // 畫好的、失敗過的、正在畫的，它自己會略過
  }
  /** 開著的課被終端機那邊改動了（開始、結束、寫了新的）：把新的推給網頁。 */
  function watch(): void {
    for (const id of listeners.keys()) {
      const sent = pushed.get(id);
      if (!sent || live.queue.isRunning(id)) continue;
      let f: LessonFiles;
      try {
        f = library.read(id);
      } catch (e) {
        // 開著的頁面要知道打不開了；它會再問一次原因
        dismiss(id);
        process.stderr.write(`讀不出這堂課（${id}）：${e instanceof Error ? e.stack : e}\n`);
        continue;
      }
      const mark = markOf(f);
      if (mark === sent.mark) continue;
      sent.mark = mark;
      sendNew(id, f.commands);
      resumePictures(f);
      for (const [key, entry] of pictures(id).known()) tell(id, { type: 'asset', key, entry });
      changed(id);
    }
  }
  const watching = setInterval(watch, WATCH_MS);
  watching.unref();

  return {
    view, changed, dismiss, pictures, resumePictures,
    /** 每一堂開著的課都重新說一次狀態。 */
    allChanged(): void {
      for (const id of listeners.keys()) changed(id);
    },
    /** 老師寫好一條，已經存檔了。index 從 1 起算。 */
    command(id: string, index: number, command: BoardCommand): void {
      tell(id, { type: 'command', index, command });
      const sent = pushed.get(id);
      if (sent) sent.total = index;
      pictures(id).see(command);
    },
    /** 課程資料夾要移走了：還在畫的插圖不再寫入。 */
    stopPictures(id: string): void {
      illustrators.get(id)?.stop();
      illustrators.delete(id);
    },
    /** 從第 from 條之後開始補送，再接著推新的。回傳取消函式。 */
    async subscribe(id: string, from: number, send: (u: Update) => void): Promise<() => void> {
      // 等完老師的狀態之後一口氣讀完、送完、登記，中間的變化才不會漏掉
      const problem = await teacherProblem(id);
      if (from === 0 && !listeners.get(id)?.size) opening(id); // 斷線重連的會從後面接，不算重新打開
      const lesson = snapshot(id, problem);
      const f = library.read(id);
      f.commands.forEach((command, i) => { if (i + 1 > from) send({ type: 'command', index: i + 1, command }); });
      // 終端機那邊在上課時插圖由它的 server 生，這裡只讀狀態
      resumePictures(f);
      for (const [key, entry] of pictures(id).known()) send({ type: 'asset', key, entry });
      send({ type: 'state', lesson });
      const set = listeners.get(id) ?? new Set();
      if (!set.size) pushed.set(id, { mark: markOf(f), total: f.commands.length });
      listeners.set(id, set);
      set.add(send);
      return () => {
        set.delete(send);
        if (set.size || listeners.get(id) !== set) return;
        listeners.delete(id);
        pushed.delete(id);
      };
    },
    close(): void { clearInterval(watching); },
  };
}
export type Push = ReturnType<typeof openPush>;
