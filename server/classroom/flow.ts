// 上課流程：備課、收事件、叫老師、下課收尾；同時最多兩堂在寫，其他排隊。
// 課程資料夾是唯一正本：每一步先存檔再通知，server 隨時被關掉都接得回來。
import path from 'node:path';
import { createIllustrator, readApiKey } from './illustrate.mjs';
import { answersHidden, checkBlueprint, hiddenDetail, isPlanTitle, learnerBlueprint, sourceLines, withoutExtraTitles, withoutPreface, writeBlueprint } from './blueprint.mjs';
import { answerTo, learnerMessage, saveTutor } from './events.mjs';
import type { Times } from './settings.ts';
import { createTurnWriter } from './writer.ts';
import { answeredUpTo, isQuestion } from '../library/catch-up.ts';
import type { HomeRecord, Library, LessonFiles } from '../library/index.ts';
import { appendEventLocked, FILES, latestTurn, LessonError, openTurn, readEvents, withLock } from '../library/store.mjs';
import { adoptMaterials, loadMaterials, type Uploads } from '../library/uploads.ts';
import { chosenOptions, exportReview, writtenAnswers } from '../review/review.mjs';
import { stopServer } from '../terminal/server.mjs';
import type { AssetEntry, Language, LearnerEvent, LessonStatus, LessonTeacher, LessonView, Material, NewMaterial, SourceTrouble, Step, TeacherChoice, Update } from '../../shared/lesson.ts';
import { daysBetween } from '../../shared/days.ts';
import { MATERIAL_PROBLEMS, overLimit } from '../../shared/materials.ts';
import { DEFAULT_TUTOR, DONT_KNOW, nonEmpty } from '../../shared/rules.mjs';
import { inTerminal, usingMaterials } from '../../shared/status.ts';
import { lessonTitle } from '../../shared/title.ts';
import { pageKey, TeacherFailure, urlsIn, type Job, type LessonEvent, type LessonForTeacher, type MaterialForTeacher, type TeacherEvent, type Teachers, type Trouble } from '../teacher/index.ts';

const MAX_WRITING = 2;
const PLAN_FIXES = 2;
/** 開課前檢查教材放不放得下時，替還沒寫的教案留的字數。英文算字母，同樣的意思大約是中文的三倍。 */
const PLAN_ROOM: Record<Language, number> = { 'zh-Hant': 3000, en: 9000 };
/** 收教材時，替學習者之後問的話留的字數。 */
const QUESTION_ROOM = 1000;
/** 多久看一次開著的課有沒有被終端機那邊改動。 */
const WATCH_MS = 1000;
const NO_SOURCE: Trouble = { code: 'none', reason: '還沒有可以用的老師來源' };

/** 這些原因的細節是我們自己寫的，或跟這堂課的內容無關；其他的可能帶著老師程式印出來的原文。 */
const SAFE_DETAILS = ['unreadable', 'check_failed', 'teacher_unavailable'];
/** 解題課、準備考試的課下課前，原文可能是截掉標題的教案，認不出哪一段是答案，所以整段不留。 */
function withoutAnswer(error: HomeRecord['error'], { head, events, home }: LessonFiles): HomeRecord['error'] {
  if (!error?.detail || !answersHidden(head.mode, events, home?.reopened)) return error;
  if (error.code === 'bad_plan') return { ...error, detail: withoutExtraTitles(error.detail) };
  if (SAFE_DETAILS.includes(error.code)) return error;
  return { ...error, detail: hiddenDetail(head.mode, head.language) };
}

/** 做不到的原因；code 給網頁對固定文字，items 是相關的教材。 */
export class FlowProblem extends Error {
  status: 400 | 404 | 409;
  code: string;
  items?: { name: string; reason: string; id?: string }[];
  constructor(status: 400 | 404 | 409, code: string, message: string, items?: FlowProblem['items']) {
    super(message);
    this.status = status;
    this.code = code;
    this.items = items;
  }
}

/** timedOut：太久沒有輸出，或寫太久。 */
interface Run { stop(): Promise<void>; timedOut: 'quiet' | 'slow' | null; step: Step; checking: boolean; startedAt: number; stalled: boolean; keepWaiting(): void }

const sameTeacher = (a: LessonTeacher | null, b: LessonTeacher | null): boolean => a?.sourceId === b?.sourceId && a?.model === b?.model && a?.effort === b?.effort;

/** 寫到一半停下來之後的狀態。 */
const STOPPED: Partial<Record<LessonStatus, LessonStatus>> = { preparing: 'not_ready', writing: 'interrupted', closing: 'done' };

const fail = (code: string, detail = '') => ({ code, detail });

export function openClassroom({ library, uploads, teachers, times }: { library: Library; uploads: Uploads; teachers: Teachers; times: Times }) {
  const queue: string[] = [];
  const runs = new Map<string, Run>();
  const running = new Map<string, Promise<void>>();
  const listeners = new Map<string, Set<(u: Update) => void>>();
  const illustrators = new Map<string, ReturnType<typeof createIllustrator>>();
  const queuedAt = new Map<string, number>();
  /** 老師停下來了，但狀態存不進檔案的課；重新開始寫就拿掉。 */
  const unsaved = new Set<string>();
  /** 開著的課推到哪裡了；mark 是當時的樣子。 */
  const pushed = new Map<string, { mark: string; total: number }>();
  const markOf = (f: LessonFiles): string => [f.status, f.events.length, f.commands.length].join();
  /** 每堂課最後一件還沒做完的事。 */
  const lastAct = new Map<string, Promise<unknown>>();
  let closing = false;
  /** 首頁關掉時，不等換老師途中的看圖測試做完。 */
  const shutdown = new AbortController();

  const tell = (id: string, u: Update) => {
    for (const fn of listeners.get(id) ?? []) fn(u);
  };
  const changed = (id: string) => {
    if (listeners.get(id)?.size) void view(id).then((lesson) => tell(id, { type: 'state', lesson }), () => {});
  };
  /** 這堂課不在了：告訴開著的頁面，之後不再推給它們。移回來再打開的頁面是新的，不跟舊的混在一起。 */
  const dismiss = (id: string) => {
    tell(id, { type: 'gone' });
    listeners.delete(id);
    pushed.delete(id);
  };
  const save = (id: string, change: Partial<HomeRecord> | ((h: HomeRecord) => Partial<HomeRecord>)): HomeRecord => {
    const home = library.update(id, typeof change === 'function' ? change : () => change);
    changed(id);
    return home;
  };
  const illustrator = (id: string) => {
    const found = illustrators.get(id);
    if (found) {
      found.reload();
      return found;
    }
    const made = createIllustrator(library.dirOf(id), (key: string, entry: AssetEntry) => tell(id, { type: 'asset', key, entry }));
    illustrators.set(id, made);
    return made;
  };

  const troubleWith = async (teacher: LessonTeacher | null | undefined): Promise<Trouble | null> => (teacher ? teachers.problem(teacher) : NO_SOURCE);
  /** 這堂課的老師現在能不能用；要查作業系統，所以跟下面同步的部分分開。 */
  async function teacherProblem(id: string): Promise<SourceTrouble | null> {
    const teacher = library.read(id).home?.teacher ?? await teachers.defaultTeacher(); // 沒在網頁上過的課沒有紀錄，接著上時用預設的
    return (await troubleWith(teacher))?.code ?? null;
  }
  const view = async (id: string): Promise<LessonView> => snapshot(id, await teacherProblem(id));
  function snapshot(id: string, problem: SourceTrouble | null): LessonView {
    const f = library.read(id);
    const s = library.summary(id);
    const h = unsaved.has(id) && f.home ? { ...f.home, queued: false, closeFailed: f.home.phase === 'closing', error: fail('crashed') } : f.home;
    const status = h !== f.home ? STOPPED[f.status] ?? f.status : f.status;
    const run = runs.get(id);
    const teacher = h ? h.teacher : null;
    const ability = teacher ? teachers.abilities(teacher) : null;
    const queued = h?.queued ?? false;
    const start = queuedAt.get(id) ?? run?.startedAt;
    return {
      id, title: f.head.title, mode: f.head.mode, tutor: f.head.tutor, language: f.head.language, status, queued,
      waitingFor: queued ? [...running.keys()].filter((x) => x !== id).flatMap((x) => { try { return [{ id: x, title: library.summary(x).title }]; } catch { return []; } }) : [],
      teacher: teacher && ability ? { ...teacher, ...teachers.label(teacher), canSearch: ability.canSearch, images: ability.images } : null,
      teacherProblem: problem,
      verified: h?.verified ?? null, webSources: h?.webSources ?? [], seen: h?.seen ?? f.commands.length, total: f.commands.length, turns: s.turns,
      answered: f.events.some((e) => isQuestion(e) && e.turn === s.turns),
      error: withoutAnswer(h?.error ?? null, f), // 存的時候擋過了；下課後才存、又再繼續上的，要在這裡擋
      progress: start ? { step: run?.step ?? 'check', startedAt: new Date(start).toISOString(), stalled: run?.stalled ?? false, checking: run?.checking ?? false } : null,
      closeFailed: h?.closeFailed ?? false, hasReview: s.hasReview, reopened: h?.reopened ?? false, takenOver: h?.takenOver ?? false, hasBlueprint: f.blueprint !== null, terminalUrl: s.terminalUrl,
      materials: h?.materials ?? [], pendingQuestions: h && status === 'writing' ? f.events.filter((e) => isQuestion(e) && e.seq > (h.turn && !queued ? h.turn.upTo : h.handledSeq)).length : 0,
      owesTurn: f.owesTurn, chosen: chosenOptions(f.events), wrote: writtenAnswers(f.events),
    };
  }

  // ---- 排隊 ----
  function schedule(id: string): void {
    unsaved.delete(id);
    if (!queue.includes(id) && !running.has(id)) queue.push(id);
    queuedAt.set(id, queuedAt.get(id) ?? Date.now());
    pump();
  }
  function pump(): void {
    while (!closing && running.size < MAX_WRITING && queue.length) {
      const id = queue.shift();
      if (id === undefined) break;
      const job = runLesson(id).catch((e) => {
        process.stderr.write(`上課流程出錯（${id}）：${e.stack || e}\n`);
        try {
          settle(id, 'crashed', '程式出錯，請重試');
        } catch (err) {
          // 狀態檔壞了、資料夾不能寫：存不進去就先記在這裡，不能停在「正在寫」，也不能讓整個首頁停掉
          unsaved.add(id);
          process.stderr.write(`記不下停下來的原因（${id}）：${err instanceof Error ? err.message : err}\n`);
        }
      }).finally(() => {
        running.delete(id);
        runs.delete(id);
        queuedAt.delete(id);
        try {
          const { home } = library.read(id);
          if (home?.phase === 'writing' && home.queued) schedule(id); // 寫的時候又有人問
        } catch (e) {
          process.stderr.write(`接續下一回合時出錯（${id}）：${e instanceof Error ? e.message : e}\n`);
        }
        pump();
        changed(id);
        for (const other of queue) changed(other);
      });
      running.set(id, job);
    }
    for (const id of queue) changed(id);
  }
  /** 同一堂課一次只做一件會停掉或重新叫老師的事：兩個分頁同時按，後面的等前面的做完再看狀態。 */
  function inOrder<T>(id: string, act: () => Promise<T>): Promise<T> {
    const mine = (lastAct.get(id) ?? Promise.resolve()).then(act, act);
    lastAct.set(id, mine);
    const done = () => { if (lastAct.get(id) === mine) lastAct.delete(id); };
    mine.then(done, done);
    return mine;
  }
  const newTurn = (): Partial<HomeRecord> => ({ phase: 'writing', queued: true, turn: null, error: null, reopened: false, writerPid: process.pid });

  /** 中斷或失敗之後的狀態：備課是沒準備好、回合是中斷、收尾是上完了。 */
  function settle(id: string, code: string, detail = ''): void {
    const f = library.read(id);
    const { home, commands } = f;
    const error = withoutAnswer(fail(code, detail), f);
    if (home?.phase === 'closing') return finishLesson(id, home.handledSeq, error);
    const phase = home?.phase === 'preparing' ? 'not_ready' as const : home?.phase === 'writing' ? 'interrupted' as const : null;
    if (phase) save(id, { phase, queued: false, writerPid: null, idleAt: home?.idleAt ?? commands.length, error });
  }

  // ---- 執行 ----
  async function runLesson(id: string): Promise<void> {
    let home = save(id, { queued: false, idleAt: null, writerPid: process.pid, error: null });
    const controller = new AbortController();
    const { signal } = controller;
    let lastOutput = Date.now();
    // 備課的時間算到第一條出現為止，中間寫好教案不重新起算
    let allowance = home.phase === 'preparing' ? times.prepare : times.turn;
    let since = Date.now();
    /** 檢查老師有自己的時間上限，不算進備課或回合。 */
    let paused = false;
    let finished: () => void = () => {};
    const over = new Promise<void>((r) => (finished = r));
    const run: Run = {
      timedOut: null, step: home.phase === 'preparing' ? 'materials' : home.phase === 'closing' ? 'final' : 'turn', checking: false, startedAt: Date.now(), stalled: false,
      async stop() {
        controller.abort();
        await over;
      },
      keepWaiting() {
        lastOutput = Date.now();
        run.stalled = false;
        changed(id);
      },
    };
    runs.set(id, run);
    const timer = setInterval(() => {
      const quiet = Date.now() - lastOutput;
      if (!run.stalled && quiet >= times.stall) {
        run.stalled = true;
        changed(id);
      }
      const reason = quiet >= times.quiet ? 'quiet' : !paused && Date.now() - since >= allowance ? 'slow' : null;
      if (reason && !signal.aborted) {
        run.timedOut = reason;
        controller.abort();
      }
    }, Math.min(1000, times.stall / 4));
    const step = (s: Step) => {
      run.step = s;
      changed(id);
    };
    const alive = () => {
      lastOutput = Date.now();
      if (run.stalled) {
        run.stalled = false;
        changed(id);
      }
    };
    changed(id);
    const { teacher: asked } = home;
    /** 寫到一半停下來；途中換過老師的話，原因是原本那位的，跟現在這位無關。 */
    const giveUp = (code: string, detail = '') => (sameTeacher(library.read(id).home?.teacher ?? null, asked) ? settle(id, code, detail) : settle(id, 'teacher_changed'));
    const release = home.teacher ? teachers.hold(home.teacher) : () => {};
    try {
      const teacher = home.teacher;
      if (!teacher) return settle(id, 'start', '這堂課還沒有選老師');
      const dir = library.dirOf(id);
      /** 每次叫老師之前都確認它測過，而且之後沒有變；途中更新過的程式要重測。 */
      const ready = async () => {
        const back = run.step;
        const from = Date.now();
        let checked = false;
        await ensureChecked(teacher, signal, () => {
          checked = true;
          paused = true;
          run.checking = true;
          step('check');
        }, alive);
        if (!checked) return;
        since += Date.now() - from;
        paused = false;
        step(back);
      };
      await ready();
      if (signal.aborted) return;

      /** 叫老師做一步，收整份文字。 */
      const work = async (job: Job, lesson: LessonForTeacher, on: (e: TeacherEvent) => Promise<void> | void) => {
        await ready();
        if (signal.aborted) return;
        for await (const e of teachers.work(teacher, lesson, job, signal)) {
          alive();
          await on(e);
          if (signal.aborted) return;
        }
      };
      /** 這堂課現在的內容；等檢查、補教案的時候可能又匯入了教材。 */
      const current = () => {
        const f = library.read(id);
        if (f.home) home = f.home;
        return lessonFor(f, { ...home, teacher });
      };
      let lesson = current();
      const ability = teachers.abilities(teacher);

      if (home.phase === 'preparing') {
        if (!lesson.blueprint) {
          const unreadable = unreadableBy(teacher, home.materials);
          if (unreadable.length) return giveUp('unreadable', unreadable.map((m) => m.name).join('、'));
          step('materials');
          const plan = await writePlan({ step: 'plan' }, lesson, work, () => step('plan'), []);
          if (signal.aborted) return;
          if (!plan.ok) return giveUp('bad_plan', plan.problems.join('\n'));
          await withLock(dir, () => {
            if (signal.aborted) return;
            writeBlueprint(dir, plan.text);
            home = save(id, { verified: plan.sources.length ? 'verified' : 'none', webSources: plan.sources });
          });
        }
        step('board');
      }
      if (signal.aborted) return;

      const final = home.phase === 'closing';
      // 補的時候又匯入的網址，接著一起補
      while (!final && home.newUrls.length && ability.canOpenUrls && library.read(id).blueprint) {
        lesson = current();
        const urls = home.newUrls;
        const plan = await writePlan({ step: 'revise_plan', urls }, lesson, work, () => {}, home.webSources);
        if (signal.aborted) return;
        // 補教案失敗不擋回合：網址還在教材裡，老師在這一回合一樣打得開
        if (plan.ok) {
          await withLock(dir, () => { if (!signal.aborted) writeBlueprint(dir, plan.text); });
          if (signal.aborted) return;
          if (home.verified === 'verified' || home.verified === 'partial') home = save(id, { webSources: plan.sources.length ? plan.sources : home.webSources });
        }
        home = save(id, (h) => ({ newUrls: h.newUrls.filter((u) => !urls.includes(u)) }));
      }

      // ---- 寫回合 ----
      // 教材跟下面的事件要是同一刻的：事件裡說匯入了，老師就要收得到內容
      lesson = current();
      const latest = latestTurn(lesson.commands);
      const kind = final ? 'final' as const : 'turn' as const;
      // 排隊時才問的也算進這回合；重試時沿用上次要回應的事件
      const { events } = lesson;
      const turn = home.turn && home.turn.kind === kind ? home.turn : { index: latest + 1, kind, from: home.handledSeq, upTo: events.at(-1)?.seq ?? 0 };
      home = save(id, { turn });
      const cannotSearch = !ability.canSearch;
      const writer = createTurnWriter({
        dir, title: lesson.title, language: lesson.language, commands: lesson.commands, turn: turn.index, closing: final, hasImageKey: Boolean(readApiKey()), signal,
        onCommand(command, index) {
          const now = library.read(id).home;
          if (now?.phase === 'preparing') {
            // 第一條出現：備課結束，從這時起算這一回合的時間
            save(id, { phase: 'writing' });
            step('turn');
            since = Date.now();
            allowance = times.turn;
          }
          if (cannotSearch && now?.verified === 'verified') save(id, { verified: 'partial' });
          tell(id, { type: 'command', index, command });
          const sent = pushed.get(id);
          if (sent) sent.total = index;
          illustrator(id).see(command);
        },
        async fix(line, problems) {
          let text = '';
          await work({ step: 'fix', line, problems }, lesson, (e) => { if (e.type === 'text') text += e.text; });
          return text.split('\n').map((l) => l.trim()).find((l) => l.startsWith('{')) ?? '';
        },
      });
      const news = events.filter((e) => e.seq > turn.from && e.seq <= turn.upTo);
      const written = lesson.commands.filter((c) => c.turn === turn.index);
      let buffer = '';
      if (!writer.complete()) await work({ step: kind, news, written }, lesson, async (e) => {
        if (e.type !== 'text') return;
        buffer += e.text;
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        for (const line of lines) await writer.line(line);
      });
      if (signal.aborted) return;
      await writer.line(buffer);
      const result = await writer.finish();
      if (signal.aborted) return;
      if (!result.written) {
        return giveUp('no_content', result.said.slice(0, 1000));
      }
      if (final) {
        // 重點整理是這回合白板上的板書；被退掉、只剩講解或打勾時要說出來，重試才補得上
        const summarized = library.read(id).commands.some((c) => c.turn === turn.index && c.do === 'note' && c.place === 'body' && nonEmpty(c.html));
        if (!summarized) return giveUp('no_summary');
        finishLesson(id, turn.upTo);
      } else {
        // 寫的時候收到的問題：跟「寫完」存在同一步，server 這時被關掉也接得回來
        const asked = readEvents(dir).some((e: LessonEvent) => isQuestion(e) && e.seq > turn.upTo);
        save(id, { ...(asked ? newTurn() : { phase: 'ready', turn: null, writerPid: null }), handledSeq: turn.upTo });
      }
    } catch (e) {
      if (signal.aborted) return;
      if (e instanceof TeacherFailure) return giveUp(e.code, e.detail);
      throw e;
    } finally {
      clearInterval(timer);
      try {
        if (run.timedOut) giveUp(run.timedOut);
      } finally {
        release();
        finished();
      }
    }
  }

  async function ensureChecked(teacher: LessonTeacher, signal: AbortSignal, show: () => void, alive: () => void): Promise<void> {
    // 上次沒過的也重測：登入、額度這類原因排除之後，設定並沒有變
    const before = teachers.checked(teacher);
    if (before?.ok) return;
    show();
    let record: typeof before = null;
    while (!record && !signal.aborted) {
      const beat = setInterval(alive, 1000); // 測試有自己的時間上限
      try {
        record = await teachers.check(teacher, signal);
      } finally {
        clearInterval(beat);
      }
    }
    if (signal.aborted || record?.ok) return;
    const bad = record?.items.filter((i) => !i.ok && i.id !== 'vision') ?? [];
    // 啟動失敗通常有更具體的原因（沒登入、額度用完），直接拿來用
    const { code, detail } = bad[0] ?? { code: null, detail: '' };
    if (code === 'login' || code === 'quota' || code === 'model' || code === 'network') throw new TeacherFailure(code, detail);
    throw new TeacherFailure('check_failed', teachers.failure(teacher) ?? '');
  }

  /** 做一份複習包；做不成時記下原因並回傳 false，上課照常。 */
  function tryReview(id: string): boolean {
    try {
      exportReview(library.dirOf(id));
      return true;
    } catch (e) {
      process.stderr.write(`複習包沒有做成（${id}）：${e instanceof Error ? e.stack : e}\n`);
      return false;
    }
  }
  /** 收尾寫好了，或做不到（給 error）：課程都算上完，也都有複習包。 */
  function finishLesson(id: string, handledSeq: number, error: HomeRecord['error'] = null): void {
    const exported = tryReview(id);
    if (!exported) error ??= fail('review_failed');
    save(id, (h) => ({ phase: 'done', turn: error ? h.turn : null, handledSeq, writerPid: null, queued: false, closeFailed: error !== null, error, reopened: false, hasReview: exported || h.hasReview }));
  }

  function lessonFor(f: LessonFiles, home: HomeRecord): LessonForTeacher {
    const ability = home.teacher ? teachers.abilities(home.teacher) : { images: false };
    const materials: MaterialForTeacher[] = loadMaterials(f.dir, home.materials).map((m) => (m.images && !ability.images ? { ...m, images: undefined, text: m.text || '（圖片，這位老師看不到）' } : m));
    return { title: f.head.title, language: f.head.language, input: f.head.input, mode: f.head.mode, detail: f.head.detail ?? null, daysSinceOpened: Math.max(0, daysBetween(new Date(f.head.createdAt), new Date())), tutor: f.head.tutor, ownTutor: library.tutors.voice(f.head.tutor), tone: f.head.tone ?? null, blueprint: f.blueprint, commands: f.commands, events: f.events, materials };
  }

  /** known：之前查過的網址，還列在新教案裡的照樣算數。 */
  async function writePlan(first: Job, lesson: LessonForTeacher, work: (j: Job, l: LessonForTeacher, on: (e: TeacherEvent) => void) => Promise<void>, onPlan: () => void, known: string[]) {
    const visited = new Set(known.map(pageKey));
    let job = first;
    let problems: string[] = [];
    for (let n = 0; n <= PLAN_FIXES; n++) {
      let text = '';
      let started = false;
      await work(job, lesson, (e) => {
        if (e.type === 'web') for (const u of e.urls) visited.add(pageKey(u));
        if (e.type !== 'text') return;
        text += e.text;
        if (!started && text.split('\n').some((l) => isPlanTitle(l, lesson.language))) {
          started = true;
          onPlan();
        }
      });
      // 有的 AI 查資料前一定會先說一句要做什麼，為了那句退回重寫會多花一倍時間
      const plan = `${withoutPreface(text.split('\n').filter((l) => !l.trim().startsWith('```')).join('\n')).trim()}\n`;
      problems = checkBlueprint(plan, lesson.language);
      if (!problems.length) {
        const listed = urlsIn(sourceLines(plan, lesson.language).join('\n'));
        const keys = listed.map(pageKey);
        return { ok: true as const, text: plan, sources: listed.filter((_, i) => visited.has(keys[i]) && keys.indexOf(keys[i]) === i) };
      }
      job = { step: 'plan', previous: { text: plan, problems } };
    }
    return { ok: false as const, problems };
  }

  // ---- 檢查 ----
  const blockTerminal = (f: LessonFiles) => {
    if (inTerminal(f.status)) changed(f.head.id); // 網頁上可能還是能上課時的樣子
    if (f.status === 'terminal') throw new FlowProblem(409, 'terminal', '這堂課正在終端機上課');
    if (f.status === 'terminal_preparing') throw new FlowProblem(409, 'terminal', '終端機那邊正在準備這堂課，請稍候');
  };
  /** 從網頁動一堂在終端機上過的課：收下在那邊匯入的教材；沒有老師的用預設的。要在 inOrder 裡呼叫，同一份教材才不會收兩次。 */
  async function adopt(id: string): Promise<LessonFiles> {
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
    const urlOf = (e: LessonEvent): unknown => (typeof e.material === 'object' && e.material !== null && 'url' in e.material ? e.material.url : null);
    const covered = imported.filter((e) => e.seq <= handled).map(urlOf);
    const newUrls = materials.flatMap((m) => (m.url && !covered.includes(m.url) ? [m.url] : []));
    library.update(id, (h) => ({
      teacher: h.teacher ?? teacher, materials: [...h.materials, ...materials], materialSeq: imported.at(-1)?.seq ?? since,
      newUrls: [...h.newUrls, ...newUrls], unconfirmed: [...h.unconfirmed, ...materials.map((m) => m.id)],
    }));
    changed(id); // 沒有繼續上的話，網頁上也看得到老師與教材
    return library.read(id);
  }
  async function mustHaveTeacher(id: string, f: LessonFiles): Promise<void> {
    const problem = await troubleWith(f.home?.teacher);
    if (problem) {
      changed(id); // 網頁上可能還是能用時的樣子
      throw new FlowProblem(409, 'teacher_unavailable', problem.reason);
    }
    const materials = f.home?.materials ?? [];
    const over = overLimit(materials);
    if (over) {
      changed(id); // 剛從終端機收下的教材，網頁上還沒列出來
      throw new FlowProblem(409, 'over_limit', `${over}，請移除幾份再繼續`, materials.map((m) => ({ id: m.id, name: m.name, reason: m.images ? 'images' : 'chars' })));
    }
  }
  const unconfirmedOf = ({ home }: LessonFiles): Material[] => (home?.materials ?? []).filter((m) => home?.unconfirmed.includes(m.id));
  /** 從終端機收下的教材，這位老師有讀不到的就先說是哪幾份，學習者確認了才繼續；問過就不再問。圖片要先用 testVision 測過。 */
  function mustConfirm(id: string, f: LessonFiles, confirmed: boolean): void {
    const fresh = unconfirmedOf(f);
    if (!fresh.length || !f.home?.teacher || !f.blueprint) return; // 還沒有教案的課，備課時會說讀不到、不會硬寫
    const items = unreadableBy(f.home.teacher, fresh);
    if (items.length && !confirmed) throw new FlowProblem(409, 'confirm', '這位老師讀不到這些教材', items);
    save(id, { unconfirmed: [] });
  }
  /** 有圖片教材、又還沒測過看不看得懂圖時，當場測；最久要幾分鐘。 */
  async function testVision(teacher: LessonTeacher, materials: Material[]): Promise<void> {
    if (!materials.some((m) => m.kind === 'images')) return;
    while (teachers.abilities(teacher).images === null && !shutdown.signal.aborted) {
      const record = await teachers.check(teacher, shutdown.signal);
      if (!record || record.ok) continue;
      // 沒登入、額度用完、程式不在了也會看不到圖：說真正的原因，不說它讀不到圖片
      const problem = await teachers.problem(teacher);
      if (problem) throw new FlowProblem(409, 'teacher_unavailable', problem.reason);
      throw new FlowProblem(409, 'check_failed', '檢查老師時沒有通過，還不知道它看不看得懂圖');
    }
  }
  /** 這個來源讀不到哪些教材；圖片要先用 testVision 測過才準。 */
  function unreadableBy(teacher: LessonTeacher, materials: Material[]): { id: string; name: string; reason: string }[] {
    const ability = teachers.abilities(teacher);
    return materials.flatMap((m) => {
      if (m.kind === 'images' && !ability.images) return [{ id: m.id, name: m.name, reason: 'image' }];
      if (m.kind === 'url' && !ability.canOpenUrls) return [{ id: m.id, name: m.name, reason: 'url' }];
      return [];
    });
  }
  /** 這位老師讀不到這份剛附上的教材時丟錯；要先測圖的話最久幾分鐘。 */
  async function mustRead(teacher: LessonTeacher, material: Material): Promise<void> {
    await testVision(teacher, [material]);
    const unreadable = unreadableBy(teacher, [material]);
    if (unreadable.length) throw new FlowProblem(400, 'unreadable_by_teacher', '目前的老師讀不到這份教材', unreadable);
  }
  /** 只看長度時用等長的內容代替，不必讀檔案。 */
  const sized = (m: Material): MaterialForTeacher => ({ name: m.name, url: m.url, text: '字'.repeat(m.chars) });
  /** 下一回合放不放得下：這些教材、還沒回應的話，加上剛說的這句。課堂紀錄會自己縮短，不算。 */
  function mustHold(f: LessonFiles, materials: Material[], fields: object): void {
    if (!f.home?.teacher) return;
    const lesson = { ...lessonFor(f, { ...f.home, materials: [] }), materials: materials.map(sized) };
    const { handledSeq } = f.home;
    const said: LessonEvent = { seq: Infinity, name: 'learner_said', turn: 0, timestamp: '', ...fields };
    if (teachers.overflow(f.home.teacher, lesson, { step: 'turn', news: [...f.events.filter((e) => e.seq > handledSeq), said], written: [] })) throw new FlowProblem(400, 'too_long', MATERIAL_PROBLEMS.too_long);
  }
  /** 學習者現在能不能說話或匯入教材。 */
  function mustBeOpen({ status, home }: LessonFiles, doing: string): void {
    if (['ready', 'writing'].includes(status) || (status === 'done' && home?.reopened)) return;
    throw new FlowProblem(409, 'bad_status', status === 'done' ? `這堂課上完了，按「再繼續上」就能${doing}` : `現在不能${doing}`);
  }
  /** 記下學習者說的並讓老師開始寫，兩件事同一步存好：中間終端機插不進來。要在鎖裡呼叫，now 是在鎖裡讀的。 */
  function record(now: LessonFiles, fields: object, change: (h: HomeRecord) => Partial<HomeRecord> = () => ({})): number {
    const { id } = now.head;
    if (now.status === 'done') { // 再繼續上
      if (tryReview(id)) save(id, { hasReview: true }); // 收尾之後才畫好的插圖也留在上一次的複習包裡
      appendEventLocked(now.dir, { name: 'lesson_reopened' });
    }
    const event = appendEventLocked(now.dir, fields);
    save(id, (h) => ({ ...(h.phase === 'writing' ? {} : newTurn()), ...change(h) }));
    return event.seq;
  }
  /** 有新的要回應：正在寫的那一回合寫完會自己接著寫。 */
  const wake = (id: string) => { if (!runs.has(id)) schedule(id); };
  const store = (input: NewMaterial): Promise<Material> | Material => (input.kind === 'url' ? uploads.addUrl(input.url) : uploads.addFile(input.name, Buffer.from(input.data, 'base64')));
  const nothingToRetry = (f: LessonFiles): boolean => (f.status === 'ready' && !f.owesTurn) || (f.status === 'done' && !f.home?.closeFailed);
  /** 停掉正在寫的或拿出佇列，等程序真的結束；不改課程狀態。回傳有沒有停掉東西。 */
  async function halt(id: string): Promise<boolean> {
    const i = queue.indexOf(id);
    if (i >= 0) queue.splice(i, 1);
    const run = runs.get(id);
    const job = running.get(id);
    if (run) {
      await run.stop();
      await job;
    }
    if (i < 0 && !run) return false;
    queuedAt.delete(id);
    return true;
  }
  /** 上次畫到一半就被關掉的插圖重畫；不然會一直停在「正在畫」。終端機那邊的白板 server 還在時由它畫。 */
  function resumePictures(f: LessonFiles): void {
    if (inTerminal(f.status)) return;
    const pictures = illustrator(f.head.id);
    for (const c of f.commands) pictures.see(c); // 畫好的、失敗過的、正在畫的，它自己會略過
  }
  /** 開著的課被終端機那邊改動了（開始、結束、寫了新的）：把新的推給網頁。 */
  function watch(): void {
    for (const id of listeners.keys()) {
      const sent = pushed.get(id);
      if (!sent || running.has(id)) continue;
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
      f.commands.slice(sent.total).forEach((command, i) => tell(id, { type: 'command', index: sent.total + i + 1, command }));
      sent.total = f.commands.length;
      resumePictures(f);
      for (const [key, entry] of Object.entries<AssetEntry>(illustrator(id).assets)) tell(id, { type: 'asset', key, entry });
      changed(id);
    }
  }
  const watching = setInterval(watch, WATCH_MS);
  watching.unref();
  const answeredProblem = () => new FlowProblem(409, 'answered', '這一題已經答過了');

  return {
    view,
    running: () => [...running.keys()],

    async start(o: { topic: string; mode: string; detail?: string; tutor: string | null; materialIds: string[]; language: Language }): Promise<string> {
      const topic = o.topic.trim();
      const wanted = [...new Set(o.materialIds)];
      const materials = wanted.map((id) => uploads.get(id));
      const gone = wanted.filter((_, i) => !materials[i]);
      if (gone.length) throw new FlowProblem(400, 'material_gone', '有教材已經過期或刪除，請重新附上', gone.map((id) => ({ id, name: '', reason: 'gone' })));
      const found = materials.filter((m) => m !== null);
      if (!topic && !found.length) throw new FlowProblem(400, 'empty', '請輸入想學的東西，或附上教材');
      const over = overLimit(found);
      if (over) throw new FlowProblem(400, 'over_limit', over);
      const teacher = await teachers.defaultTeacher();
      if (!teacher) throw new FlowProblem(409, 'no_teacher', '這台電腦上還沒有可以用的老師，請先設定');
      await testVision(teacher, found);
      const unreadable = unreadableBy(teacher, found);
      if (unreadable.length) throw new FlowProblem(400, 'unreadable_by_teacher', '目前的老師讀不到這些教材', unreadable);
      // 測的時候可能過期，或被另一個分頁拿去開課了
      const lost = found.filter((m) => !uploads.get(m.id));
      if (lost.length) throw new FlowProblem(400, 'material_gone', '有教材已經過期或刪除，請重新附上', lost.map((m) => ({ id: m.id, name: m.name, reason: 'gone' })));
      const title = lessonTitle((topic || found[0].name).split('\n')[0]);
      const over2 = teachers.overflow(teacher, { title, language: o.language, input: topic || null, mode: o.mode, detail: o.detail ?? null, daysSinceOpened: 0, tutor: o.tutor ?? DEFAULT_TUTOR, ownTutor: o.tutor === null ? null : library.tutors.voice(o.tutor), tone: null, blueprint: found.length ? '字'.repeat(PLAN_ROOM[o.language] + QUESTION_ROOM) : null, commands: [], events: [],
        materials: found.map(sized) }, { step: 'turn', news: [], written: [] });
      if (over2) {
        const biggest = found.toSorted((a, b) => b.chars - a.chars)[0];
        throw new FlowProblem(400, 'too_long', `教材比這個老師能收的長度多了約 ${over2} 字，請換小一點的，或換一個老師`, biggest ? [{ id: biggest.id, name: biggest.name, reason: 'too_long' }] : undefined);
      }
      const id = library.create({ title, mode: o.mode, detail: o.detail ?? null, input: topic || null, tutor: o.tutor, language: o.language, teacher, materials: found, ready: (dir) => uploads.attach(dir, found.map((m) => m.id)) });
      schedule(id);
      return id;
    },

    /** confirmed：學習者已經知道老師讀不到從終端機收下的一些教材，還是要繼續。 */
    async post(id: string, body: LearnerEvent, confirmed = false): Promise<number> {
      const opened = library.read(id);
      blockTerminal(opened);
      if (body.kind === 'wait') {
        runs.get(id)?.keepWaiting();
        return opened.events.at(-1)?.seq ?? 0;
      }
      const at = { run: runs.get(id), queued: queue.includes(id) };
      if (body.kind !== 'end' && body.kind !== 'reopen') {
        // 要測幾分鐘，不能排在 inOrder 裡擋住結束
        const f = await inOrder(id, () => adopt(id));
        if (f.home?.teacher && !(await troubleWith(f.home.teacher))) await testVision(f.home.teacher, unconfirmedOf(f));
      }
      return inOrder(id, async () => {
        const f = await adopt(id);
        const lastSeq = f.events.at(-1)?.seq ?? 0;
        if (body.kind === 'reopen') {
          if (f.status !== 'done') throw new FlowProblem(409, 'bad_status', '這堂課還沒上完');
          save(id, { reopened: true });
          return lastSeq;
        }
        if (body.kind === 'end') {
          if (f.status === 'done' && f.home?.reopened) { // 再繼續上之後沒有發問就結束：還是上完了
            save(id, { reopened: false });
            return lastSeq;
          }
          if (f.status === 'closing') return lastSeq; // 另一個分頁已經按了
          if (!['ready', 'writing', 'interrupted'].includes(f.status)) throw new FlowProblem(409, 'bad_status', '現在不能結束這堂課');
          const problem = await troubleWith(f.home?.teacher);
          await halt(id);
          const seq = await withLock(f.dir, () => {
            blockTerminal(library.read(id));
            const event = appendEventLocked(f.dir, { name: 'lesson_ended' });
            save(id, { phase: 'closing', queued: !problem, turn: null, error: null, writerPid: process.pid });
            return event.seq;
          }).catch((e) => {
            settle(id, 'stopped'); // 已經停掉卻寫不進去：不能留在「正在寫」
            throw e;
          });
          if (problem) finishLesson(id, library.read(id).home?.handledSeq ?? 0, fail('teacher_unavailable', problem.reason));
          else schedule(id);
          return seq;
        }
        await mustHaveTeacher(id, f);
        mustConfirm(id, f, confirmed);
        if (body.kind === 'retry') {
          const { status } = f;
          // 按下之後老師已經重新開始，或另一個分頁按了結束：不要把新的停掉
          if ((runs.has(id) && runs.get(id) !== at.run) || (queue.includes(id) && !at.queued)) return lastSeq;
          if (nothingToRetry(f)) throw new FlowProblem(409, 'bad_status', '沒有需要重試的');
          if (f.home?.error?.code === 'review_failed') {
            finishLesson(id, f.home.handledSeq); // 重點整理寫好了，只差複習包
            return lastSeq;
          }
          await halt(id);
          const restarted = await withLock(f.dir, () => {
            const now = library.read(id);
            blockTerminal(now);
            if (nothingToRetry(now)) return false; // 停的時候剛好寫完了
            const open = now.owesTurn ? openTurn(now.commands) : 0; // 終端機只寫了前段的回合，從後面接著寫
            const phase = status === 'preparing' || status === 'not_ready' ? (now.commands.length ? 'writing' : 'preparing') : status === 'closing' || status === 'done' ? 'closing' : 'writing';
            save(id, { phase, queued: true, error: null, closeFailed: false, writerPid: process.pid, ...(open ? { turn: { index: open, kind: 'turn', from: now.home?.handledSeq ?? 0, upTo: lastSeq } } : {}) });
            return true;
          });
          if (restarted) schedule(id);
          return lastSeq;
        }
        // 檢查和寫入在同一個鎖裡一次做完：兩個分頁同時送，只有一個會成功
        const seq: number = await withLock(f.dir, () => {
          const now = library.read(id);
          blockTerminal(now); // 剛剛才在終端機打開
          const { commands } = now;
          const latest = latestTurn(commands);
          const clientId = 'clientId' in body && body.clientId ? { clientId: body.clientId } : {};
          if (body.kind === 'answer') {
            const offer = commands.find((c) => c.turn === body.turn && c.do === 'ask');
            const answered = now.events.some((e) => isQuestion(e) && e.turn === latest);
            if (body.turn !== latest || answered) throw answeredProblem();
            if (now.status !== 'ready' || !offer) throw new FlowProblem(409, 'bad_status', '現在不能回答這一題');
            const options = Array.isArray(offer.options) ? offer.options.map(String) : [];
            const fields = body.dontKnow ? { type: 'quick', text: DONT_KNOW[now.head.language] }
              : { type: 'choice', text: options[body.optionIndex ?? -1] ?? '', about: offer.about, forTurn: body.turn, optionIndex: body.optionIndex };
            return record(now, { ...learnerMessage(fields, commands, now.events, now.head.language), ...clientId });
          }
          mustBeOpen(now, '發問');
          const said = learnerMessage(body, commands, now.events, now.head.language);
          mustHold(now, now.home?.materials ?? [], said); // 記下來才發現放不下的話，這堂課會卡在這一回合
          return record(now, { ...said, ...clientId });
        });
        wake(id);
        return seq;
      });
    },

    /** 附上教材，讀好存起來。預設的老師讀不到時不收；沒有老師、它現在不能用時先收下，開課時再說。signal 中止代表檢查到一半就移除，檔案立刻刪除。 */
    async attach(input: NewMaterial, signal: AbortSignal): Promise<Material> {
      const material = await store(input);
      const drop = () => { uploads.remove(material.id); };
      if (signal.aborted) drop();
      signal.addEventListener('abort', drop);
      try {
        const teacher = await teachers.defaultTeacher();
        if (!teacher) return material;
        await mustRead(teacher, material);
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
      const text = input.text ?? '';
      /** 現在能不能收這份：教材可能從另一個分頁又多了幾份，所以寫入前再問一次。 */
      const mustFit = (f: LessonFiles, material: Material): void => {
        const all = [...f.home?.materials ?? [], material];
        const over = overLimit(all);
        if (over) throw new FlowProblem(400, 'over_limit', over);
        mustHold(f, all, { text: text + '字'.repeat(QUESTION_ROOM) });
      };
      const check = async (): Promise<LessonFiles> => {
        const f = await adopt(id);
        await mustHaveTeacher(id, f);
        mustBeOpen(f, '匯入教材');
        return f;
      };
      const before = await inOrder(id, check);
      const teacher = before.home?.teacher;
      if (teacher) await testVision(teacher, unconfirmedOf(before));
      const material = await store(input);
      try {
        // 要測幾分鐘，不能排在 inOrder 裡擋住發問與結束
        if (teacher) await mustRead(teacher, material);
        await inOrder(id, async () => {
          const latest = await check();
          mustConfirm(id, latest, confirmed);
          const now = latest.home?.teacher;
          if (now && !sameTeacher(now, teacher ?? null)) await mustRead(now, material); // 測的時候換過老師
          await withLock(library.dirOf(id), () => {
            const f = library.read(id);
            blockTerminal(f);
            mustBeOpen(f, '匯入教材');
            mustFit(f, material);
            uploads.attach(f.dir, [material.id]);
            const said = nonEmpty(text) ? answerTo(input.forTurn, f.commands, f.events) : {};
            record(f, { name: 'learner_said', type: 'material', text, ...said, material: { kind: material.url ? 'url' : 'file', name: material.name, ...(material.url ? { url: material.url } : {}) } },
              (h) => ({ materials: [...h.materials, material], newUrls: material.url ? [...h.newUrls, material.url] : h.newUrls }));
          });
          wake(id);
        });
      } catch (e) {
        uploads.remove(material.id); // 已經搬進課程資料夾的不受影響
        throw e;
      }
      return material;
    },
    /** 移除這堂課的一份教材；沒有這份時 false。老師正在用時不能移除。 */
    removeMaterial(lessonId: string, materialId: string): Promise<boolean> {
      return inOrder(lessonId, async () => {
        const f = await adopt(lessonId);
        const held = f.home?.materials.find((m) => m.id === materialId);
        if (!held) return false;
        if (usingMaterials(f.status)) throw new FlowProblem(409, 'bad_status', '老師正在用這份教材，等它寫完再移除');
        save(lessonId, (h) => ({ materials: h.materials.filter((m) => m.id !== materialId), newUrls: h.newUrls.filter((u) => u !== held.url) }));
        uploads.detach(f.dir, materialId);
        return true;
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
      await library.rename(id, lessonTitle(title));
      changed(id);
    },
    /** 試講一句：上課頁用那堂課的 AI 與語言，首頁用預設的 AI 與指定的語言。不寫進課程，也不占同時在寫的名額。 */
    async tryVoice({ language, ...voice }: { name: string; how: string; language: Language }, lessonId: string | null, signal: AbortSignal): Promise<string> {
      const lesson = lessonId === null ? null : library.read(lessonId);
      const teacher = lesson?.home?.teacher ?? await teachers.defaultTeacher();
      return teachers.tryVoice({ ...voice, language: lesson?.head.language ?? language }, teacher, signal);
    },
    /** 換這堂課的老師，下一回合生效。 */
    async setTutor(id: string, tutor: string): Promise<void> {
      library.tutors.mustExist(tutor);
      const f = library.read(id);
      blockTerminal(f);
      await withLock(f.dir, () => saveTutor(f.dir, tutor));
      changed(id);
    },
    /** 老師設定改過了：開著的課重新說一次老師能不能用、看不看得懂圖。 */
    teachersChanged(): void {
      for (const id of listeners.keys()) changed(id);
    },
    /** 只換這堂課的老師，下一次呼叫生效；正在寫的那一回合由原本的寫完。 */
    async setTeacher(id: string, choice: TeacherChoice, confirmed: boolean): Promise<void> {
      const usable = async (): Promise<LessonTeacher> => {
        const chosen = teachers.choose(choice);
        const problem = await teachers.problem(chosen);
        if (!chosen || problem) throw new FlowProblem(409, 'teacher_unavailable', problem?.reason ?? '');
        return chosen;
      };
      const changeable = async (): Promise<{ f: LessonFiles; home: HomeRecord }> => {
        const f = await adopt(id);
        if (['preparing', 'closing'].includes(f.status) || !f.home) throw new FlowProblem(409, 'bad_status', '老師正在備課或收尾，等它寫完再換');
        return { f, home: f.home };
      };
      const { home: before } = await inOrder(id, changeable);
      const chosen = teachers.choose(choice);
      // 現在用的那個沒通過時，下一次叫它之前會再測，不用擋
      const failed = chosen && !sameTeacher(chosen, before.teacher) ? teachers.failure(chosen) : null;
      if (failed) throw new FlowProblem(409, 'check_failed', `這個模型測過沒有通過：${failed}`);
      // 要測幾分鐘，不能排在 inOrder 裡擋住發問與結束
      await testVision(await usable(), before.materials);
      return inOrder(id, async () => {
        const { f, home } = await changeable();
        const teacher = await usable(); // 測的途中可能刪掉了
        if (sameTeacher(home.teacher, teacher)) return;
        if (!sameTeacher(home.teacher, before.teacher)) throw new FlowProblem(409, 'changed_elsewhere', '這堂課剛才已經換過老師了');
        const items = unreadableBy(teacher, home.materials);
        if (items.length && !f.blueprint) throw new FlowProblem(409, 'unreadable_by_teacher', '教案還沒寫好，不能換成讀不到教材的老師', items);
        const over = teachers.overflow(teacher, { ...lessonFor(f, { ...home, teacher }), commands: [], events: [] }, { step: 'turn', news: [], written: [] });
        if (over) throw new FlowProblem(409, 'too_long', `教材與教案比這個老師能收的長度多了約 ${over} 字，不能換`);
        if (items.length && !confirmed) throw new FlowProblem(409, 'confirm', '新的老師讀不到這些教材', items);
        // 上次停下來是原本那位的原因；只差複習包沒做成的，重試時不會叫老師
        const stale = home.error && home.error.code !== 'review_failed';
        save(id, { teacher, unconfirmed: [], ...(stale ? { error: fail('teacher_changed') } : {}) });
      });
    },
    /** 停掉終端機那邊的白板 server，之後這堂課歸網頁管。它收尾時會等還在畫的插圖，最久一分半鐘。 */
    takeover(id: string): Promise<void> {
      return inOrder(id, async () => {
        const f = library.read(id);
        if (f.status !== 'terminal') throw new FlowProblem(409, 'not_terminal', '這堂課沒有在終端機上課');
        // 先擋住終端機的寫入再停：等它收尾的時候不會又多寫一回合
        await withLock(f.dir, () => save(id, { takenOver: true }));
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

    /** 停掉正在寫的或拿出佇列，狀態變成停掉之後的樣子。沒在寫時不做事。 */
    async stop(id: string): Promise<void> {
      if (await halt(id)) settle(id, 'stopped');
    },
    trash(id: string): Promise<void> {
      return inOrder(id, async () => {
        blockTerminal(library.read(id));
        await this.stop(id);
        illustrators.get(id)?.stop();
        illustrators.delete(id);
        library.trash(id);
        dismiss(id);
      });
    },

    /** 從第 from 條之後開始補送，再接著推新的。回傳取消函式。 */
    async subscribe(id: string, from: number, send: (u: Update) => void): Promise<() => void> {
      // 等完老師的狀態之後一口氣讀完、送完、登記，中間的變化才不會漏掉
      const problem = await teacherProblem(id);
      // 按了「再繼續上」沒發問就離開，再打開時是上完了。斷線重連的會從後面接，不算重新打開
      if (from === 0 && !listeners.get(id)?.size && library.read(id).home?.reopened) save(id, { reopened: false });
      const lesson = snapshot(id, problem);
      const f = library.read(id);
      f.commands.forEach((command, i) => { if (i + 1 > from) send({ type: 'command', index: i + 1, command }); });
      // 終端機那邊在上課時插圖由它的 server 生，這裡只讀狀態
      resumePictures(f);
      const pictures = illustrator(id);
      for (const [key, entry] of Object.entries<AssetEntry>(pictures.assets)) send({ type: 'asset', key, entry });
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
    /** 給學習者看的教案；還沒寫好時 null。 */
    blueprint(id: string): string | null {
      const { dir, home } = library.read(id);
      return learnerBlueprint(dir, { reopened: home?.reopened });
    },
    /** 複習包的檔案。上完的課照現在的內容重做一份；再繼續上之後，到下次收尾前都是上一次的。 */
    async review(id: string): Promise<string> {
      const before = library.read(id);
      if (before.status === 'done') {
        resumePictures(before); // 重開之後可能沒有打開過這堂課
        await illustrator(id).settled();
      }
      const f = library.read(id); // 等插圖的時候可能又繼續上了
      if (f.status === 'done') return exportReview(f.dir);
      if (!library.summary(id).hasReview) throw new FlowProblem(409, 'no_review', '這堂課還沒上完，沒有複習包');
      return path.join(f.dir, FILES.review);
    },
    /** 這堂課的插圖檔；不在清單裡時 null。 */
    asset(id: string, name: string): { file: string; mimeType: string } | null {
      const entry = Object.values<{ status?: string; file?: string; mimeType?: string }>(illustrator(id).assets).find((a) => a.status === 'ready' && a.file === name);
      return entry?.file ? { file: path.join(library.dirOf(id), FILES.assetsDir, path.basename(entry.file)), mimeType: entry.mimeType ?? 'application/octet-stream' } : null;
    },

    /** server 啟動時：排隊中的繼續排，寫到一半的照停掉之後的狀態處理。 */
    recover(): void {
      for (const id of library.ids()) {
        let home: HomeRecord | null;
        let status: LessonFiles['status'];
        try {
          ({ home, status } = library.read(id));
        } catch (e) {
          process.stderr.write(`讀不出這堂課（${id}）：${e instanceof Error ? e.message : e}\n`);
          continue; // 列表會顯示有幾堂
        }
        try {
          if (home && ['preparing', 'writing', 'closing'].includes(home.phase)) {
            if (home.queued && status !== 'terminal') {
              save(id, { writerPid: process.pid });
              schedule(id);
            } else settle(id, 'restarted');
          }
        } catch (e) {
          // 一堂課接不回來，不能讓整個首頁打不開
          process.stderr.write(`重新啟動後接不回這堂課（${id}）：${e instanceof Error ? e.stack : e}\n`);
        }
      }
    },
    /** server 要關了：停掉所有老師，狀態留給下次啟動。 */
    async close(): Promise<void> {
      closing = true;
      clearInterval(watching);
      shutdown.abort();
      await Promise.all([...runs.keys()].map((id) => this.stop(id)));
    },
  };
}
export type Classroom = ReturnType<typeof openClassroom>;
