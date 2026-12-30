// 老師：給它這一步要做什麼與這堂課的內容，它逐段吐出文字與上網紀錄。外面不知道後面是哪一家 AI。
import { lockStatus, type LockStatus } from './lock/index.ts';
import { agentById } from './agents/index.ts';
import { checkSource, runnerFor } from './check.ts';
import { cleanRuns } from './processes.ts';
import { openModels } from './models.ts';
import { buildPrompt, PromptTooLong, voicePrompt, type Voice, type Job, type LessonForTeacher, type PromptOptions } from './prompt.ts';
import { acceptsImages, canOpenUrls, canSearch, failureText, maxCharsOf, openSources, SourceProblem, type CheckRecord, type SourceInput } from './sources.ts';
import { TUTOR_LIMITS } from '../../shared/rules.mjs';
import { API_EFFORTS, checkProblem, ownModel } from '../../shared/teacher-options.ts';
import type { LessonTeacher, ModelOption, SourceTrouble, SourceView, TeacherChoice, TeacherList } from '../../shared/lesson.ts';
import { TeacherFailure, type StoredSource, type TeacherEvent } from './types.ts';

export { SourceProblem, sourceInput, type CheckRecord, type SourceInput } from './sources.ts';
export { TeacherFailure, type TeacherEvent, type FailureCode } from './types.ts';
export { pageKey, urlsIn } from './urls.ts';
export { type Job, type LessonForTeacher, type LessonEvent, type MaterialForTeacher } from './prompt.ts';

/** 原因已經說清楚的，不再附程式最後的訊息。 */
const SELF_EXPLAINED = ['login', 'quota', 'model', 'network'];
/** 試講到一半失敗的原因，給學習者看的。 */
const whyFailed = (s: StoredSource, { code, detail }: TeacherFailure): string => [checkProblem(s.kind, code), SELF_EXPLAINED.includes(code) ? '' : detail].filter(Boolean).join('\n');

/** 可以選的思考強度；空的代表不支援。 */
const effortsOf = (s: StoredSource): string[] => agentById(s.id)?.efforts ?? (s.api ? API_EFFORTS[s.api.provider] : []);

export interface Trouble { code: SourceTrouble; reason: string }
export interface Abilities { canSearch: boolean; canOpenUrls: boolean; images: boolean | null; maxChars: number }

export function openTeachers(root: string, options: { hasImageKey: () => boolean; /** 測試一項最長多久。 */ checkMs: number; /** 問模型清單最多等多久。 */ modelsMs: number; /** 試講的一句最多講多久，不含檢查。 */ voiceMs: number }) {
  const sources = openSources(root);
  const run = runnerFor(root);
  let lock: Promise<LockStatus> | undefined;
  const lockNow = (): Promise<LockStatus> => (lock ??= lockStatus());
  /** 同一個來源同時只測一次，後來的等同一份結果；等的人都走了才停。 */
  const checking = new Map<string, { sourceId: string; stop: AbortController; waiting: number; done: Promise<CheckRecord | null> }>();
  async function measure(s: StoredSource, signal: AbortSignal): Promise<CheckRecord | null> {
    if (signal.aborted) return null;
    const key = sources.fingerprint(s);
    let job = checking.get(key);
    if (!job) {
      const stop = new AbortController();
      job = { sourceId: s.id, stop, waiting: 0, done: checkSource(root, sources, s, stop.signal, options.checkMs).finally(() => checking.delete(key)) };
      checking.set(key, job);
    }
    job.waiting += 1;
    try {
      return await Promise.race([job.done, new Promise<null>((r) => signal.addEventListener('abort', () => r(null), { once: true }))]);
    } finally {
      job.waiting -= 1;
      if (signal.aborted && !job.waiting) {
        job.stop.abort();
        await job.done.catch(() => {}); // 程序真的結束才算停掉；結果已經沒有人要
      }
    }
  }
  /** 正在寫的課用的來源。中途刪掉時，那一回合照樣用它寫完。records 是測過的結果，照設定的摘要找。 */
  const held = new Map<string, { source: StoredSource; lessons: number; records: Map<string, CheckRecord> }>();
  const checkOf = (s: StoredSource): CheckRecord | null => {
    const kept = held.get(s.id);
    const record = sources.check(s) ?? kept?.records.get(sources.fingerprint(s)) ?? null;
    if (record) kept?.records.set(record.fingerprint, record);
    return record;
  };
  const find = (t: LessonTeacher): StoredSource | undefined => {
    const kept = held.get(t.sourceId);
    return sources.forLesson(t) ?? (kept && { ...kept.source, model: t.model, effort: t.effort });
  };
  /** 首頁關掉時中止還在測的。 */
  const closing = new AbortController();
  const askModels = openModels(root, options.modelsMs, closing.signal);
  /** 正在試講的那一個；整個首頁一次只有一個。 */
  let trying: AbortController | null = null;

  const trouble = async (s: StoredSource): Promise<Trouble | null> => {
    if (!sources.installed(s)) return { code: 'not_installed', reason: '這台電腦沒有安裝' };
    if (s.kind === 'api') return null;
    const l = await lockNow();
    return l.ok ? null : { code: 'lock', reason: l.reason };
  };
  const promptOptions = (s: StoredSource): PromptOptions => ({ maxChars: maxCharsOf(s), canSearch: canSearch(s), canOpenUrls: canOpenUrls(s), hasImageKey: options.hasImageKey() });
  const unavailable = async (s: StoredSource): Promise<string | null> => (await trouble(s))?.reason ?? null;
  /** tested：剛測完、沒有存的結果。 */
  const view = async (s: StoredSource, tested: CheckRecord | null = null): Promise<SourceView> => {
    const reason = await unavailable(s);
    const record = reason ? null : tested ?? sources.check(s);
    const agent = agentById(s.id);
    const { fingerprint: _f, ...check } = record ?? { fingerprint: '' };
    return {
      id: s.id, kind: s.kind, name: s.name, model: s.model, effort: s.effort, maxChars: s.maxChars, usableChars: maxCharsOf(s),
      efforts: effortsOf(s),
      available: !reason, reason, canSearch: canSearch(s), wholeTurn: agent?.wholeTurn ?? false, testing: [...checking.values()].some((job) => job.sourceId === s.id),
      ...sources.tested(s), check: 'at' in check ? check : null,
      ...(s.command ? { command: { program: s.command.file.split('/').pop() ?? '', hasArgs: s.command.args.length > 0, folders: s.command.folders } } : {}),
      ...(s.api ? { api: { provider: s.api.provider, baseUrl: s.api.baseUrl, hasKey: Boolean(s.api.key) } } : {}),
    };
  };

  return {
    /** 啟動時停掉上次留下的老師程序。 */
    cleanUp: (): void => cleanRuns(root),
    async list(): Promise<TeacherList> {
      const l = await lockNow();
      const views = await Promise.all(sources.list().map((s) => view(s)));
      const wanted = sources.defaultId();
      const usable = (id: string | null) => views.some((v) => v.id === id && v.available);
      return { sources: views, defaultId: usable(wanted) ? wanted : views.find((v) => v.kind === 'agent' && v.available)?.id ?? null, lock: l };
    },
    async view(id: string): Promise<SourceView | null> {
      const s = sources.get(id);
      return s ? view(s) : null;
    },
    /** 改成測過沒通過的模型或強度時不收；沒改這兩項的照存。 */
    async save(id: string | null, input: SourceInput): Promise<SourceView> {
      const old = id === null ? undefined : sources.get(id);
      const next = sources.draft(id, input);
      const record = sources.check(next);
      if (old && (old.model !== next.model || old.effort !== next.effort) && record && !record.ok) throw new SourceProblem('check_failed', `這個模型測過沒有通過：${failureText(record)}`);
      return view(sources.put(id, input));
    },
    /** 這個來源能選哪些模型；問不到時 null。自己填的指令、模型 API 只有設定裡那一個。 */
    async models(id: string): Promise<ModelOption[] | null> {
      const s = sources.get(id);
      if (!s) throw new SourceProblem('not_found', '沒有這個來源');
      if (s.kind === 'agent') return await trouble(s) ? null : askModels(s);
      return [ownModel({ ...s, efforts: effortsOf(s) })];
    },
    /**
     * 照這個口吻把固定的一件事講一次。沒測過的先檢查；再按一次會停掉前一個。
     * 做不到時丟 SourceProblem：no_teacher、check_failed、timeout、failed、replaced。
     */
    async tryVoice(voice: Voice, teacher: LessonTeacher | null, signal: AbortSignal): Promise<string> {
      trying?.abort();
      const mine = new AbortController();
      trying = mine;
      const stop = AbortSignal.any([signal, mine.signal, closing.signal]);
      const stopped = () => (mine.signal.aborted ? new SourceProblem('replaced', '換成別的試講了') : new SourceProblem('failed', '試講停掉了'));
      const s = teacher && find(teacher);
      try {
        const reason = s ? await unavailable(s) : '還沒有可以用的 AI';
        if (!s || reason) throw new SourceProblem('no_teacher', reason ?? '');
        let record = checkOf(s);
        while (!record?.ok && !stop.aborted) {
          record = await this.check(teacher, stop);
          if (record && !record.ok) throw new SourceProblem('check_failed', failureText(record));
        }
        if (stop.aborted) throw stopped();
        const limit = AbortSignal.timeout(options.voiceMs);
        let text = '';
        for await (const e of run(s, { prompt: voicePrompt(voice), images: [] }, AbortSignal.any([stop, limit]))) if (e.type === 'text') text += e.text;
        if (stop.aborted) throw stopped();
        if (limit.aborted) throw new SourceProblem('timeout', '等太久，沒有講完');
        const said = Array.from(text.trim()).slice(0, TUTOR_LIMITS.sample).join('');
        if (!said) throw new SourceProblem('failed', '它沒有回答');
        return said;
      } catch (e) {
        if (!s || !(e instanceof TeacherFailure)) throw e;
        throw stop.aborted ? stopped() : new SourceProblem('failed', whyFailed(s, e));
      } finally {
        if (trying === mine) trying = null;
      }
    },
    remove: (id: string): void => sources.remove(id),
    /**
     * 測一個來源，結果在回傳的 check。沒給 input 是測已存的設定；
     * 有給就先測改過之後的樣子，通過才存，沒通過時已存的完全不變。
     */
    async test(id: string, input?: SourceInput): Promise<SourceView> {
      for (;;) {
        const saved = sources.get(id);
        if (!saved) throw new SourceProblem('not_found', '沒有這個來源');
        const s = input ? sources.draft(id, input) : saved;
        const reason = await unavailable(s);
        if (reason) throw new SourceProblem('teacher_unavailable', reason);
        const record = await measure(s, closing.signal);
        if (closing.signal.aborted) return view(saved);
        if (!record) continue; // 別人先開始的那次停掉了，重新測
        // 只改名字這類不影響測試的，沒通過也存得下來，而且是已存設定的新結果
        if (input && !record.ok && sources.fingerprint(s) !== sources.fingerprint(saved)) return view(s, record);
        if (input) sources.put(id, input);
        sources.saveCheck(s, record);
        return view(sources.get(id) ?? s);
      }
    },
    /** 停掉還在測的，等程序結束。 */
    async close(): Promise<void> {
      closing.abort();
      await Promise.allSettled([...checking.values()].map((job) => job.done));
    },
    /** 設成新課要用的，可以同時換它的模型與強度；測過沒通過的不收，原本的完全不變。 */
    async setDefault(choice: TeacherChoice): Promise<void> {
      const s = sources.get(choice.sourceId);
      const reason = s && await unavailable(s);
      if (reason) throw new SourceProblem('teacher_unavailable', reason);
      sources.setDefault(choice);
    },
    /** 新課要用的：預設來源與它現在的模型。 */
    async defaultTeacher(): Promise<LessonTeacher | null> {
      const { defaultId } = await this.list();
      const s = defaultId ? sources.get(defaultId) : undefined;
      return s ? { sourceId: s.id, model: s.model, effort: s.effort } : null;
    },
    /** 這堂課的來源現在能不能用；不能用時說明原因。 */
    async problem(t: LessonTeacher | null): Promise<Trouble | null> {
      const s = t && sources.forLesson(t);
      return s ? trouble(s) : { code: 'gone', reason: '這個來源已經不在了' };
    },
    /** 來源的名字與種類；已經刪掉時都是 null。 */
    label(t: LessonTeacher): { name: string | null; kind: SourceView['kind'] | null } {
      const s = sources.get(t.sourceId);
      return { name: s?.name ?? null, kind: s?.kind ?? null };
    },
    /** 學習者替一堂課選的老師；沒有這個來源時 null。 */
    choose(c: TeacherChoice): LessonTeacher | null {
      const s = sources.get(c.sourceId);
      if (!s) return null;
      if (s.kind === 'command') return { sourceId: s.id, model: s.model, effort: s.effort };
      // 內建 agent 的模型空白是用它自己的預設；模型 API 一定要有名稱
      const model = c.model ?? s.model;
      return { sourceId: s.id, model: s.kind === 'api' ? model || s.model : model, effort: c.effort ?? s.effort };
    },
    /** images 是 null 代表還不知道：沒測過，或上次沒登入這類原因沒測成。 */
    abilities(t: LessonTeacher): Abilities {
      const s = find(t);
      if (!s) return { canSearch: false, canOpenUrls: false, images: false, maxChars: 0 };
      const record = checkOf(s);
      return { canSearch: canSearch(s), canOpenUrls: canOpenUrls(s), images: !acceptsImages(s) ? false : record?.ok ? record.images : null, maxChars: maxCharsOf(s) };
    },
    /** 已經測過、設定也沒變的結果。 */
    checked(t: LessonTeacher): CheckRecord | null {
      const s = find(t);
      return s ? checkOf(s) : null;
    },
    /** 這個模型與強度測過沒通過的原因；沒測過或通過時 null。 */
    failure(t: LessonTeacher): string | null {
      const record = this.checked(t);
      return record && !record.ok ? failureText(record) : null;
    },
    /** 測一次並存起來；中止時 null。來源不在時丟 TeacherFailure。 */
    async check(t: LessonTeacher, signal: AbortSignal): Promise<CheckRecord | null> {
      const s = find(t);
      if (!s) throw new TeacherFailure('start', '這個來源已經不在了');
      const record = await measure(s, signal);
      if (record) {
        sources.saveCheck(s, record);
        held.get(s.id)?.records.set(record.fingerprint, record);
      }
      return record;
    },
    /** 這堂課要開始寫了：到呼叫回傳的函式之前，來源刪掉也還用得到。 */
    hold(t: LessonTeacher): () => void {
      const source = sources.forLesson(t);
      if (!source) return () => {};
      const kept = held.get(t.sourceId) ?? { source, lessons: 0, records: new Map() };
      kept.source = source;
      kept.lessons += 1;
      held.set(t.sourceId, kept);
      return () => {
        kept.lessons -= 1;
        if (!kept.lessons) held.delete(t.sourceId);
      };
    },
    /** 這一步的內容放不放得進這個來源；放得下回傳 0，放不下回傳超過多少字。 */
    overflow(t: LessonTeacher, lesson: LessonForTeacher, job: Job): number {
      const s = find(t);
      if (!s) return 0;
      try {
        buildPrompt(lesson, job, promptOptions(s));
        return 0;
      } catch (e) {
        if (e instanceof PromptTooLong) return e.over;
        throw e;
      }
    },
    /** 做一步。中止時整組程序結束後才返回；做不到時丟 TeacherFailure。 */
    async* work(t: LessonTeacher, lesson: LessonForTeacher, job: Job, signal: AbortSignal): AsyncGenerator<TeacherEvent> {
      const s = find(t);
      if (!s) throw new TeacherFailure('start', '這個來源已經不在了');
      const reason = await unavailable(s);
      if (reason) throw new TeacherFailure('start', reason);
      let call;
      try {
        call = buildPrompt(lesson, job, promptOptions(s));
      } catch (e) {
        if (e instanceof PromptTooLong) throw new TeacherFailure('too_long', `超過 ${e.over} 字`);
        throw e;
      }
      yield* run(s, call, signal);
    },
  };
}

export type Teachers = ReturnType<typeof openTeachers>;
