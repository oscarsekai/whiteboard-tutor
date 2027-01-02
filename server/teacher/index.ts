// 老師：給它這一步要做什麼與這堂課的內容，它逐段吐出文字與上網紀錄。外面不知道後面是哪一家 AI。
import type { LessonTeacher, ModelOption, SourceTrouble, SourceView, TeacherChoice, TeacherList } from '../../shared/lesson.ts';
import type { CheckRecord, SourceInput } from '../../shared/schemas/teacher-sources.ts';
import { ownModel } from '../../shared/teacher-options.ts';
import { runnerFor } from './check.ts';
import { seesImages } from './check-result.ts';
import { openChecking } from './checking.ts';
import { fingerprint } from './fingerprint.ts';
import { openHeld } from './held.ts';
import { lockStatus, type LockStatus } from './lock/index.ts';
import { openModels } from './models.ts';
import { cleanRuns } from './processes.ts';
import { buildPrompt, PromptTooLong, type Job, type LessonForTeacher, type PromptOptions } from './prompt.ts';
import { failureText, openSources } from './saved-sources.ts';
import { SourceProblem } from './source-problem.ts';
import { traitsOf } from './traits.ts';
import { openVoices } from './try-voice.ts';
import { TeacherFailure, type StoredSource, type TeacherEvent, type TeacherOptions } from './types.ts';

export { firstFailed, seesImages, whyFailed } from './check-result.ts';
export { SourceProblem } from './source-problem.ts';
export { TeacherFailure, type TeacherEvent, type FailureCode } from './types.ts';
export { type Job, type LessonForTeacher, type LessonEvent, type MaterialForTeacher } from './prompt.ts';

export interface Trouble { code: SourceTrouble; reason: string }
export interface Abilities { canSearch: boolean; canOpenUrls: boolean; images: boolean | null; maxChars: number }

export function openTeachers(root: string, options: TeacherOptions) {
  const sources = openSources(root);
  const run = runnerFor(root);
  let lock: Promise<LockStatus> | undefined;
  const lockNow = (): Promise<LockStatus> => (lock ??= lockStatus());
  const { checkOf, find, hold, saveCheck } = openHeld(sources);
  const { isTesting, measure, settled } = openChecking(root, { stepMs: options.checkMs, checkCommand: options.checkCommand });
  /** 首頁關掉時中止還在測的。 */
  const closing = new AbortController();
  const askModels = openModels(root, options.modelsMs, closing.signal);

  const trouble = async (s: StoredSource): Promise<Trouble | null> => {
    if (!sources.installed(s)) return { code: 'not_installed', reason: '這台電腦沒有安裝' };
    if (s.kind === 'api') return null;
    const l = await lockNow();
    return l.ok ? null : { code: 'lock', reason: l.reason };
  };
  const promptOptions = (s: StoredSource): PromptOptions => {
    const { maxChars, canSearch, canOpenUrls } = traitsOf(s);
    return { maxChars, canSearch, canOpenUrls, hasImageKey: options.hasImageKey() };
  };
  const unavailable = async (s: StoredSource): Promise<string | null> => (await trouble(s))?.reason ?? null;
  /** tested：剛測完、沒有存的結果。 */
  const view = async (s: StoredSource, tested: CheckRecord | null = null): Promise<SourceView> => {
    const reason = await unavailable(s);
    const record = reason ? null : tested ?? sources.check(s);
    const { efforts, maxChars, canSearch, wholeTurn } = traitsOf(s);
    const { fingerprint: _f, ...check } = record ?? { fingerprint: '' };
    return {
      id: s.id, kind: s.kind, name: s.name, model: s.model, effort: s.effort, maxChars: s.maxChars, usableChars: maxChars, efforts,
      available: !reason, reason, canSearch, wholeTurn, testing: isTesting(s.id),
      ...sources.tested(s), check: 'at' in check ? check : null,
      ...(s.command ? { command: {
        program: s.command.file.split('/').pop() ?? '', hasArgs: s.command.args.length > 0, folders: s.command.folders,
      } } : {}),
      ...(s.api ? { api: { provider: s.api.provider, baseUrl: s.api.baseUrl, hasKey: Boolean(s.api.key) } } : {}),
    };
  };

  /** 測一次並存起來；中止時 null。來源不在時丟 TeacherFailure。 */
  const check = async (t: LessonTeacher, signal: AbortSignal): Promise<CheckRecord | null> => {
    const s = find(t);
    if (!s) throw new TeacherFailure('start', '這個來源已經不在了');
    const record = await measure(s, signal);
    if (record) saveCheck(s, record);
    return record;
  };
  const tryVoice = openVoices({ run, find, unavailable, checkOf, check, closing: closing.signal, voiceMs: options.voiceMs });

  return {
    /** 啟動時停掉上次留下的老師程序。 */
    cleanUp: (): void => cleanRuns(root),
    async list(): Promise<TeacherList> {
      const l = await lockNow();
      const views = await Promise.all(sources.list().map((s) => view(s)));
      const wanted = sources.defaultId();
      const usable = (id: string | null) => views.some((v) => v.id === id && v.available);
      const defaultId = usable(wanted) ? wanted : views.find((v) => v.kind === 'agent' && v.available)?.id ?? null;
      return { sources: views, defaultId, lock: l };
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
      if (old && (old.model !== next.model || old.effort !== next.effort) && record && !record.ok) {
        throw new SourceProblem('check_failed', `這個模型測過沒有通過：${failureText(record)}`);
      }
      return view(sources.put(id, input));
    },
    /** 這個來源能選哪些模型；問不到時 null。自己填的指令、模型 API 只有設定裡那一個。 */
    async models(id: string): Promise<ModelOption[] | null> {
      const s = sources.get(id);
      if (!s) throw new SourceProblem('not_found', '沒有這個來源');
      if (s.kind === 'agent') return await trouble(s) ? null : askModels(s);
      return [ownModel({ ...s, efforts: traitsOf(s).efforts })];
    },
    /** 照這個口吻把固定的一件事講一次。做不到時丟 SourceProblem。 */
    tryVoice,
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
        if (input && !record.ok && fingerprint(s) !== fingerprint(saved)) return view(s, record);
        if (input) sources.put(id, input);
        sources.saveCheck(s, record);
        return view(sources.get(id) ?? s);
      }
    },
    /** 停掉還在測的，等程序結束。 */
    async close(): Promise<void> {
      closing.abort();
      await settled();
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
    /** images 是 null 代表還不知道，見 seesImages。 */
    abilities(t: LessonTeacher): Abilities {
      const s = find(t);
      if (!s) return { canSearch: false, canOpenUrls: false, images: false, maxChars: 0 };
      const { canSearch, canOpenUrls, images, maxChars } = traitsOf(s);
      return { canSearch, canOpenUrls, images: images && seesImages(checkOf(s)), maxChars };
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
    check,
    /** 這堂課要開始寫了：到呼叫回傳的函式之前，來源刪掉也還用得到。 */
    hold,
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
