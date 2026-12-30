// 老師來源的設定檔：每個來源各存一份，跟預設用哪一個分開；測試結果記在「來源＋模型＋設定」上。
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { AGENTS, agentById, findAgent, findOnPath } from './agents/index.ts';
import { commandProblem, openableFolder, programMoved } from './folders.ts';
import { realPlace } from './place.ts';
import { openDataRoot, readSaved } from '../files/index.ts';
import { CHECK_NAMES, isServiceUrl, MAX_CHARS_RANGE, PLACE_PROBLEMS, type PlaceProblem } from '../../shared/teacher-options.ts';
import type { LessonTeacher, SourceView, TeacherChoice } from '../../shared/lesson.ts';
import type { Provider, StoredSource } from './types.ts';

const CHECK_VERSION = 3;
/** 查不到長度、學習者也沒填的來源。 */
const UNKNOWN_MAX_CHARS = 30_000;
const API_MAX_CHARS = { anthropic: 180_000, openai: 180_000, google: 400_000, openrouter: null, compatible: null };

const storedSchema = z.object({
  id: z.string(), kind: z.enum(['agent', 'command', 'api']), name: z.string(), model: z.string(), effort: z.string(), maxChars: z.number().int().positive().nullable(),
  command: z.object({ file: z.string(), args: z.array(z.string()), folders: z.array(z.string()), place: z.string().nullable().default(null) }).optional(),
  api: z.object({ provider: z.enum(['anthropic', 'openai', 'google', 'openrouter', 'compatible']), baseUrl: z.string(), key: z.string() }).optional(),
});
const itemSchema = z.object({ id: z.enum(['start', 'lock', 'tools', 'format', 'vision']), ok: z.boolean(), code: z.string().nullable().default(null), detail: z.string() });
const checkSchema = z.object({ fingerprint: z.string(), at: z.string(), ok: z.boolean(), images: z.boolean(), items: z.array(itemSchema), firstCommandSeconds: z.number().nullable() });
const fileSchema = z.object({ sources: z.array(storedSchema), defaultId: z.string().nullable(), checks: z.record(z.string(), checkSchema) });

export type CheckItem = z.infer<typeof itemSchema>;
export type CheckRecord = z.infer<typeof checkSchema>;
type SettingsFile = z.infer<typeof fileSchema>;

/** 網頁送來要存的設定；沒給的欄位沿用已存的，key 給空字串、參數給空陣列代表清除。 */
export const sourceInput = z.object({
  kind: z.enum(['agent', 'command', 'api']).optional(),
  name: z.string().trim().max(60).optional(),
  model: z.string().trim().max(200).optional(),
  effort: z.string().trim().max(20).optional(),
  maxChars: z.number().int().min(MAX_CHARS_RANGE.min).max(MAX_CHARS_RANGE.max).nullable().optional(),
  command: z.object({ file: z.string().trim().min(1).optional(), args: z.array(z.string()).optional(), folders: z.array(z.string().trim().min(1)).optional() }).optional(),
  api: z.object({ provider: z.enum(['anthropic', 'openai', 'google', 'openrouter', 'compatible']), baseUrl: z.string().trim().default(''), key: z.string().trim().optional() }).optional(),
});
export type SourceInput = z.infer<typeof sourceInput>;

/** 存不了的原因，code 給網頁對固定文字。 */
export class SourceProblem extends Error {
  code: string;
  /** 哪個資料夾或程式不能用；reason 是 PlaceProblem。 */
  items?: { name: string; reason: PlaceProblem }[];
  constructor(code: string, message: string, items?: SourceProblem['items']) {
    super(message);
    this.code = code;
    this.items = items;
  }
}
const notAllowed = (name: string, reason: PlaceProblem) => new SourceProblem('folder_not_allowed', `${name}：${PLACE_PROBLEMS[reason]}`, [{ name, reason }]);

const hash = (v: string | Buffer): string => crypto.createHash('sha256').update(v).digest('hex');

/** 內容摘要；不是檔案或讀不到時 null。 */
function fileHash(file: string): string | null {
  try {
    return fs.statSync(file).isFile() ? hash(fs.readFileSync(file)) : null;
  } catch {
    return null;
  }
}

/** 一個參數裡可能是檔案的部分：整個，以及每個 `=` 後面，例如 `--file=路徑`。 */
const filesIn = (arg: string): string[] => [arg, ...[...arg.matchAll(/=/g)].map((m) => arg.slice(m.index + 1))];

/** 這個來源現在的樣子。任何一項變了，之前的測試結果就不算數。只存摘要，看不出 key 與參數。 */
function fingerprint(s: StoredSource): string {
  const parts: unknown[] = [CHECK_VERSION, process.platform, s.kind, s.id, s.model, s.effort, s.api, s.command];
  if (s.kind === 'agent') {
    const agent = agentById(s.id);
    const installed = agent && findAgent(agent);
    if (installed) {
      const st = fs.statSync(installed.file);
      parts.push(installed.file, st.size, st.mtimeMs);
    }
  } else if (s.command) {
    const file = path.isAbsolute(s.command.file) ? s.command.file : findOnPath(s.command.file) ?? '';
    parts.push(fileHash(file), ...s.command.args.flatMap(filesIn).map((a) => fileHash(path.resolve(path.dirname(file), a))));
  }
  return hash(JSON.stringify(parts));
}

/** 沒通過的那幾項；看不懂圖不算。 */
const failedItems = (record: CheckRecord): CheckItem[] => record.items.filter((i) => !i.ok && i.id !== 'vision');
/** 沒通過的是哪幾項、為什麼。 */
export const failureText = (record: CheckRecord): string => failedItems(record).map((i) => `沒通過「${CHECK_NAMES[i.id]}」${i.detail ? `：${i.detail}` : ''}`).join('\n');

export function openSources(root: string) {
  const file = path.join(root, 'teachers.json');
  const builtin = (id: string): StoredSource | undefined => {
    const a = agentById(id);
    return a && { id: a.id, kind: 'agent', name: a.name, model: '', effort: '', maxChars: null };
  };
  const load = (): SettingsFile => {
    // 只有檔案不存在才是第一次使用；讀不到也當成空的話，下次存檔會蓋掉原本的來源與 key
    return readSaved(file, (text) => fileSchema.parse(JSON.parse(text))) ?? { sources: [], defaultId: null, checks: {} };
  };
  const save = (data: SettingsFile): void => {
    openDataRoot(root);
    const tmp = `${file}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, file);
  };
  const all = (d: SettingsFile): StoredSource[] => [...AGENTS.flatMap((a) => d.sources.find((s) => s.id === a.id) ?? builtin(a.id) ?? []), ...d.sources.filter((s) => s.kind !== 'agent')];
  /** 換掉同一個來源，沒有就加在最後。 */
  const replaced = (d: SettingsFile, next: StoredSource): StoredSource[] => [...d.sources.filter((s) => s.id !== next.id), next];
  const installed = (s: StoredSource): boolean => {
    const agent = agentById(s.id);
    return s.kind !== 'agent' || Boolean(agent && findAgent(agent));
  };
  const checkKey = (s: StoredSource): string => `${s.id}|${s.model}|${s.effort}`;
  const check = (d: SettingsFile, s: StoredSource): CheckRecord | null => {
    const c = d.checks[checkKey(s)];
    return c && c.fingerprint === fingerprint(s) ? c : null;
  };

  return {
    list: (): StoredSource[] => all(load()),
    get: (id: string): StoredSource | undefined => all(load()).find((s) => s.id === id),
    installed,
    /** 這堂課的來源加上它自己記的模型；來源已經刪掉時 undefined。 */
    forLesson(t: LessonTeacher): StoredSource | undefined {
      const s = all(load()).find((x) => x.id === t.sourceId);
      return s && { ...s, model: t.model, effort: t.effort };
    },
    /** 預設來源；沒選過，或選的已經不在時，用第一個偵測到的內建 agent。 */
    defaultId(): string | null {
      const d = load();
      const list = all(d);
      if (d.defaultId && list.some((s) => s.id === d.defaultId && installed(s))) return d.defaultId;
      return list.find((s) => s.kind === 'agent' && installed(s))?.id ?? null;
    },
    /**
     * 有給模型、強度就一起換；一次寫進檔案，不會只存一半。
     * 有沒有安裝、檔案鎖能不能用由呼叫端先查（要問作業系統），這裡只看測試結果。
     */
    setDefault({ sourceId, model, effort }: TeacherChoice): void {
      const d = load();
      const s = all(d).find((x) => x.id === sourceId);
      if (!s) throw new SourceProblem('not_found', '沒有這個來源');
      const changed = model !== undefined || effort !== undefined;
      const next = changed ? this.draft(sourceId, { model, effort }) : s;
      if (check(d, next)?.ok === false) throw new SourceProblem('check_failed', '這個來源測試沒通過，不能設成使用中');
      save({ ...d, defaultId: sourceId, ...(changed ? { sources: replaced(d, next) } : {}) });
    },
    /** 新增（沒有 id）或修改之後會是什麼樣子；只檢查，不存。 */
    draft(id: string | null, input: SourceInput): StoredSource {
      const d = load();
      const old = id ? all(d).find((s) => s.id === id) : undefined;
      if (id && !old) throw new SourceProblem('not_found', '沒有這個來源');
      const kind = old?.kind ?? input.kind;
      if (!kind || (!old && kind === 'agent')) throw new SourceProblem('invalid', '要說明是哪一種來源');
      const next: StoredSource = {
        id: old?.id ?? `${kind}-${crypto.randomUUID().slice(0, 8)}`, kind,
        name: input.name || old?.name || (kind === 'command' ? '自己填的指令' : '模型 API'),
        model: input.model ?? old?.model ?? '', effort: input.effort ?? old?.effort ?? '', maxChars: input.maxChars === undefined ? old?.maxChars ?? null : input.maxChars,
      };
      if (kind === 'agent') next.name = old?.name ?? next.name;
      if (kind === 'command') {
        // 網頁拿不到已存的完整路徑，沒重填就沿用
        const c = { ...old?.command, ...input.command };
        const { file } = c;
        if (!file) throw new SourceProblem('invalid', '要填啟動指令');
        const folders = (c.folders ?? []).map((folder) => {
          const found = openableFolder(folder, root);
          if ('problem' in found) throw notAllowed(folder, found.problem);
          return found.place;
        });
        const before = old?.command;
        const program = path.isAbsolute(file) ? file : findOnPath(file);
        const found = program && fs.existsSync(program) ? program : null;
        // 同一個程式只是再存一次：老師在這之前換過的位置，不能當成學習者選的
        const problem = found && ((before?.place && before.file === file ? programMoved(found, before) : null) ?? commandProblem(found, root));
        if (found && problem) throw notAllowed(found, problem);
        next.command = { file, args: c.args ?? [], folders, place: found && realPlace(found) };
      }
      if (kind === 'api') {
        const a = input.api ?? old?.api;
        if (!a) throw new SourceProblem('invalid', '要選是哪一家的 API');
        if (a.provider === 'compatible' && !isServiceUrl(a.baseUrl)) throw new SourceProblem('invalid', '網址要以 http:// 或 https:// 開頭，不含帳號密碼');
        if (!next.model) throw new SourceProblem('invalid', '要填模型名稱');
        const moved = old?.api && (old.api.provider !== a.provider || old.api.baseUrl !== a.baseUrl);
        // 舊 key 不會送到新網址
        if (moved && a.key === undefined && old.api?.key) throw new SourceProblem('key_required', '換了服務或網址，請重新填 key');
        const key = a.key ?? old?.api?.key ?? '';
        if (!key && a.provider !== 'compatible') throw new SourceProblem('key_required', '要填 API key');
        next.api = { provider: a.provider, baseUrl: a.provider === 'compatible' ? a.baseUrl : '', key };
      }
      return next;
    },
    put(id: string | null, input: SourceInput): StoredSource {
      const next = this.draft(id, input);
      const d = load();
      save({ ...d, sources: replaced(d, next) });
      return next;
    },
    remove(id: string): void {
      const d = load();
      const s = d.sources.find((x) => x.id === id);
      if (agentById(id)) throw new SourceProblem('invalid', '內建的來源不能刪');
      if (!s) throw new SourceProblem('not_found', '沒有這個來源');
      save({ sources: d.sources.filter((x) => x.id !== id), defaultId: d.defaultId === id ? null : d.defaultId, checks: Object.fromEntries(Object.entries(d.checks).filter(([k]) => !k.startsWith(`${id}|`))) });
    },
    check: (s: StoredSource): CheckRecord | null => check(load(), s),
    /** 這個來源測過的每一個模型與強度，分成沒通過與通過；設定改過、程式更新過的不算。 */
    tested(s: StoredSource): Pick<SourceView, 'failed' | 'passed'> {
      const d = load();
      const now = Object.entries(d.checks).flatMap(([key, record]) => {
        if (!key.startsWith(`${s.id}|`)) return [];
        const cut = key.lastIndexOf('|');
        const [model, effort] = [key.slice(s.id.length + 1, cut), key.slice(cut + 1)];
        return check(d, { ...s, model, effort }) ? [{ model, effort, record }] : [];
      });
      return {
        failed: now.flatMap(({ model, effort, record }) => (record.ok ? [] : [{ model, effort, items: failedItems(record).map((i) => i.id) }])),
        passed: now.flatMap(({ model, effort, record }) => (record.ok ? [{ model, effort }] : [])),
      };
    },
    fingerprint,
    /** record.fingerprint 是開始測之前的樣子：測的途中設定變了，結果就對不上，不會被當成新設定的結果。 */
    saveCheck(s: StoredSource, record: CheckRecord): void {
      const d = load();
      if (!all(d).some((x) => x.id === s.id)) return; // 測的途中刪掉了
      save({ ...d, checks: { ...d.checks, [checkKey(s)]: record } });
    },
  };
}

export type Sources = ReturnType<typeof openSources>;

export function maxCharsOf(s: StoredSource): number {
  if (s.maxChars) return s.maxChars;
  if (s.kind === 'agent') return agentById(s.id)?.maxChars ?? UNKNOWN_MAX_CHARS;
  return (s.api && API_MAX_CHARS[s.api.provider]) ?? UNKNOWN_MAX_CHARS;
}

/**
 * 各家模型 API 能不能上網查、打不打得開指定的網址；要跟 adapters/models.ts 給的工具一致。
 * OpenAI 的搜尋工具只說部分模型會打開網頁，不保證，當成打不開。
 */
const API_WEB: Record<Provider, { search: boolean; openUrls: boolean }> = {
  anthropic: { search: true, openUrls: true }, google: { search: true, openUrls: true }, openai: { search: true, openUrls: false },
  openrouter: { search: false, openUrls: false }, compatible: { search: false, openUrls: false },
};
export const canSearch = (s: StoredSource): boolean => s.kind === 'agent' || (s.api ? API_WEB[s.api.provider].search : false);
export const canOpenUrls = (s: StoredSource): boolean => (s.kind === 'agent' ? agentById(s.id)?.opensUrls ?? false : s.api ? API_WEB[s.api.provider].openUrls : false);
/** 有沒有辦法把圖片交給它；看不看得懂另外測。 */
export const acceptsImages = (s: StoredSource): boolean => (s.kind === 'agent' ? agentById(s.id)?.images ?? false : s.kind === 'api');
