// 執行一次：讓老師把一堂課往前寫一步（備課加第一回合、一回合，或收尾）。
// 逾時、檢查 AI、補教案、重寫都在這裡；對外只給進度與一個結果，課程狀態怎麼變由課程動作決定。
import type { LessonWriter } from '../../library/store.ts';
import { TeacherFailure, type Job, type LessonForTeacher, type TeacherEvent, type Teachers } from '../../teacher/index.ts';
import type { BoardCommand, LessonTeacher, Material, Step } from '../../../shared/lesson.ts';
import { nonEmpty } from '../../../shared/rules.ts';
import { unreadableBy } from '../readable.ts';
import { ensureChecked } from './check.ts';
import { openClock, type RunTimes } from './clock.ts';
import { writePlan, type Plan } from './plan.ts';
import { createTurnWriter } from './writer.ts';

/** AI 說了什麼最多留多少字。 */
const SAID_MAX = 1000;

export type RunKind = 'prepare' | 'turn' | 'final';
/** 這一回合要回應 from 之後、到 upTo 為止的事件。 */
export interface TurnRange { index: number; kind: 'turn' | 'final'; from: number; upTo: number }
export interface LessonNow { lesson: LessonForTeacher; materials: Material[]; newUrls: string[]; webSources: string[] }

/** 執行途中要讀、要存的東西。存檔的方式與課程狀態由課程動作決定。 */
export interface RunLesson {
  /** 這堂課現在的內容；等檢查、補教案的時候可能又匯入了教材。 */
  now(): LessonNow;
  /** 備課的教案寫好了。signal 中止了就不能再寫。 */
  planned(plan: Plan, signal: AbortSignal): Promise<void>;
  /** 這些網址補過了；plan 是 null 代表沒補成，教案不變。 */
  revised(urls: string[], plan: Plan | null, signal: AbortSignal): Promise<void>;
  /** 開始寫一回合。內容和要回應的事件要是同一刻的：事件裡說匯入了，老師就要收得到內容。 */
  openTurn(kind: TurnRange['kind']): { lesson: LessonForTeacher; turn: TurnRange };
  /** 拿到這堂課的寫入鎖再做 act。 */
  write(act: (w: Pick<LessonWriter, 'commands'>) => void): Promise<void>;
  /** 備課的第一條指令出現了。 */
  began(): void;
  /** 存好一條指令；index 從 1 起算。 */
  wrote(command: BoardCommand, index: number, canSearch: boolean): void;
}

export interface RunOptions {
  kind: RunKind;
  teacher: LessonTeacher;
  ai: Pick<Teachers, 'abilities' | 'checked' | 'check' | 'failure' | 'work'>;
  lesson: RunLesson;
  times: RunTimes;
  hasImageKey(): boolean;
  /** 進度變了。 */
  changed(): void;
}

export interface Progress { step: Step; checking: boolean; startedAt: number; stalled: boolean }
/** stopped：學習者停掉的。failed 的 code 是原因，逾時是 quiet、slow。 */
export type Outcome = { end: 'done'; upTo: number } | { end: 'stopped' } | { end: 'failed'; code: string; detail: string };
export interface Run {
  readonly progress: Readonly<Progress>;
  /** 學習者按了繼續等：沒有輸出的時間重新算。 */
  keepWaiting(): void;
  /** 停掉；老師的程序真的結束後 result 才會完成。 */
  stop(): void;
  /** 程式自己的錯誤會丟出來。 */
  result: Promise<Outcome>;
}

const FIRST_STEP: Record<RunKind, Step> = { prepare: 'materials', turn: 'turn', final: 'final' };
const STOPPED: Outcome = { end: 'stopped' };
const failed = (code: string, detail = ''): Outcome => ({ end: 'failed', code, detail });

export function startRun({ kind, teacher, ai, lesson: store, times, hasImageKey, changed }: RunOptions): Run {
  const controller = new AbortController();
  const { signal } = controller;
  const progress: Progress = { step: FIRST_STEP[kind], checking: false, startedAt: Date.now(), stalled: false };
  let preparing = kind === 'prepare';
  const clock = openClock({
    times, preparing, signal,
    stalled(yes) {
      progress.stalled = yes;
      changed();
    },
    stop: () => controller.abort(),
  });
  const step = (s: Step): void => {
    progress.step = s;
    changed();
  };

  async function ready(): Promise<void> {
    const back = progress.step;
    const checked = await ensureChecked({
      ai, teacher, signal, alive: clock.alive,
      started() {
        clock.pause();
        progress.checking = true;
        step('check');
      },
    });
    if (!checked) return;
    clock.resume();
    step(back);
  }
  /** 叫老師做一步，收整份文字。中止時安靜返回。 */
  async function work(job: Job, lesson: LessonForTeacher, on: (e: TeacherEvent) => Promise<void> | void): Promise<void> {
    await ready();
    if (signal.aborted) return;
    for await (const e of ai.work(teacher, lesson, job, signal)) {
      clock.alive();
      await on(e);
      if (signal.aborted) return;
    }
  }

  /** 寫教案；做不到時回傳結果。 */
  async function prepare({ lesson, materials }: LessonNow, ability: ReturnType<typeof ai.abilities>): Promise<Outcome | null> {
    if (!lesson.blueprint) {
      const unreadable = unreadableBy(ability, materials);
      if (unreadable.length) return failed('unreadable', unreadable.map((m) => m.name).join('、'));
      step('materials');
      const written = await writePlan({
        first: { step: 'plan' }, language: lesson.language, known: [],
        work: (job, on) => work(job, lesson, on), onTitle: () => step('plan'),
      });
      if (signal.aborted) return STOPPED;
      if ('problems' in written) return failed('bad_plan', written.problems.join('\n'));
      await store.planned(written.plan, signal);
    }
    step('board');
    return null;
  }

  /** 上課中附的網址補進教案。補的時候又匯入的，接著一起補。 */
  async function revise(): Promise<void> {
    for (;;) {
      const { lesson, newUrls, webSources } = store.now();
      if (!newUrls.length || !lesson.blueprint) return;
      const written = await writePlan({
        first: { step: 'revise_plan', urls: newUrls }, language: lesson.language, known: webSources,
        work: (job, on) => work(job, lesson, on),
      });
      if (signal.aborted) return;
      // 補教案失敗不擋回合：網址還在教材裡，老師在這一回合一樣打得開
      await store.revised(newUrls, 'plan' in written ? written.plan : null, signal);
      if (signal.aborted) return;
    }
  }

  async function writeTurn(canSearch: boolean): Promise<Outcome> {
    const { lesson, turn } = store.openTurn(kind === 'final' ? 'final' : 'turn');
    const writer = createTurnWriter({
      write: store.write, title: lesson.title, language: lesson.language, commands: lesson.commands, turn: turn.index,
      closing: kind === 'final', hasImageKey: hasImageKey(), signal,
      onCommand(command, index) {
        if (preparing) {
          preparing = false;
          store.began();
          step('turn');
          clock.turnBegan();
        }
        store.wrote(command, index, canSearch);
      },
      async fix(line, problems) {
        let text = '';
        await work({ step: 'fix', line, problems }, lesson, (e) => { if (e.type === 'text') text += e.text; });
        return text.split('\n').map((l) => l.trim()).find((l) => l.startsWith('{')) ?? '';
      },
    });
    const news = lesson.events.filter((e) => e.seq > turn.from && e.seq <= turn.upTo);
    const written = lesson.commands.filter((c) => c.turn === turn.index);
    let buffer = '';
    if (!writer.complete()) {
      await work({ step: turn.kind, news, written }, lesson, async (e) => {
        if (e.type !== 'text') return;
        buffer += e.text;
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        for (const line of lines) await writer.line(line);
      });
    }
    if (signal.aborted) return STOPPED;
    await writer.line(buffer);
    const result = await writer.finish();
    if (signal.aborted) return STOPPED;
    if (!result.written) return failed('no_content', result.said.slice(0, SAID_MAX));
    // 重點整理是這回合白板上的板書；被退掉、只剩講解或打勾時要說出來，重試才補得上
    const summarized = lesson.commands.some((c) => c.turn === turn.index && c.do === 'note' && c.place === 'body' && nonEmpty(c.html));
    return kind === 'final' && !summarized ? failed('no_summary') : { end: 'done', upTo: turn.upTo };
  }

  async function steps(): Promise<Outcome> {
    await ready();
    if (signal.aborted) return STOPPED;
    const now = store.now();
    const ability = ai.abilities(teacher);
    const stuck = preparing ? await prepare(now, ability) : null;
    if (stuck) return stuck;
    if (signal.aborted) return STOPPED;
    if (kind !== 'final' && ability.canOpenUrls) await revise();
    if (signal.aborted) return STOPPED;
    return writeTurn(ability.canSearch);
  }
  async function toOutcome(): Promise<Outcome> {
    let outcome = STOPPED;
    try {
      outcome = await steps();
    } catch (e) {
      if (!signal.aborted) {
        if (!(e instanceof TeacherFailure)) throw e;
        outcome = failed(e.code, e.detail);
      }
    } finally {
      clock.close();
    }
    const timedOut = clock.timedOut();
    return timedOut ? failed(timedOut) : outcome;
  }

  changed();
  return {
    progress,
    keepWaiting() {
      const { stalled } = progress;
      clock.alive(); // 本來在顯示還在等的，這裡就說過了
      if (!stalled) changed();
    },
    stop: () => controller.abort(),
    result: toOutcome(),
  };
}
