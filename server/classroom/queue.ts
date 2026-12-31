// 排隊：同時最多兩堂在寫，其他等前面的寫完；同一堂課一次只做一件會停掉或重新叫老師的事。

const MAX_WRITING = 2;

export interface QueueOptions {
  /** 寫這堂課，寫完或停掉才完成；不會丟錯。 */
  run(id: string): Promise<void>;
  /** 停掉正在寫的。 */
  stop(id: string): void;
  /** 寫完了；要接著再排一次時回傳 true。 */
  ended(id: string): boolean;
  /** 這堂課的排隊狀況變了。 */
  changed(id: string): void;
}

export function openQueue({ run, stop, ended, changed }: QueueOptions) {
  const waiting: string[] = [];
  const running = new Map<string, Promise<void>>();
  const since = new Map<string, number>();
  /** 每堂課最後一件還沒做完的事。 */
  const lastAct = new Map<string, Promise<unknown>>();
  let closed = false;

  function add(id: string): void {
    if (!waiting.includes(id) && !running.has(id)) waiting.push(id);
    since.set(id, since.get(id) ?? Date.now());
    pump();
  }
  function pump(): void {
    while (!closed && running.size < MAX_WRITING && waiting.length) {
      const id = waiting.shift();
      if (id === undefined) break;
      const job = run(id).finally(() => {
        running.delete(id);
        since.delete(id);
        if (ended(id)) add(id);
        pump();
        changed(id);
        for (const other of waiting) changed(other);
      });
      running.set(id, job);
    }
    for (const id of waiting) changed(id);
  }

  return {
    add,
    isWaiting: (id: string): boolean => waiting.includes(id),
    isRunning: (id: string): boolean => running.has(id),
    running: (): string[] => [...running.keys()],
    /** 從什麼時候開始排的，含正在寫的。 */
    since: (id: string): number | undefined => since.get(id),
    /** 停掉正在寫的或拿出佇列，等程序真的結束；不改課程狀態。回傳有沒有停掉東西。 */
    async halt(id: string): Promise<boolean> {
      const i = waiting.indexOf(id);
      if (i >= 0) waiting.splice(i, 1);
      const job = running.get(id);
      if (job) {
        stop(id);
        await job;
      }
      if (i < 0 && !job) return false;
      since.delete(id);
      return true;
    },
    /** 排在這堂課前一件事的後面做：兩個分頁同時按，後面的等前面的做完再看狀態。要等幾分鐘的事不能放進來，見 slow-check.ts。 */
    inOrder<T>(id: string, act: () => Promise<T>): Promise<T> {
      const mine = (lastAct.get(id) ?? Promise.resolve()).then(act, act);
      lastAct.set(id, mine);
      const done = () => { if (lastAct.get(id) === mine) lastAct.delete(id); };
      mine.then(done, done);
      return mine;
    },
    /** 之後不再開始新的。 */
    close(): void { closed = true; },
  };
}
export type Queue = ReturnType<typeof openQueue>;
