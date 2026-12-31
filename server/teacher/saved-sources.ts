// 老師來源的設定檔：每個來源各存一份，跟預設用哪一個分開；測試結果記在「來源＋模型＋設定」上。
import fs from 'node:fs';
import path from 'node:path';
import type { LessonTeacher, SourceView, TeacherChoice } from '../../shared/lesson.ts';
import {
  savedSources, type CheckItem, type CheckRecord, type SavedSources, type SourceInput,
} from '../../shared/schemas/teacher-sources.ts';
import { CHECK_NAMES } from '../../shared/teacher-options.ts';
import { openDataRoot, readSaved } from '../files/index.ts';
import { draftOf } from './draft.ts';
import { fingerprint } from './fingerprint.ts';
import { findAgent } from './programs.ts';
import { SourceProblem } from './source-problem.ts';
import { agentById, AGENTS } from './sources/index.ts';
import type { Agent } from './sources/source.ts';
import type { StoredSource } from './types.ts';

/** 沒通過的那幾項；看不懂圖不算。 */
const failedItems = (record: CheckRecord): CheckItem[] => record.items.filter((i) => !i.ok && i.id !== 'vision');
/** 沒通過的是哪幾項、為什麼。 */
export const failureText = (record: CheckRecord): string =>
  failedItems(record).map((i) => `沒通過「${CHECK_NAMES[i.id]}」${i.detail ? `：${i.detail}` : ''}`).join('\n');

export function openSources(root: string) {
  const file = path.join(root, 'teachers.json');
  const builtin = ({ id, name }: Agent): StoredSource => ({ id, kind: 'agent', name, model: '', effort: '', maxChars: null });
  const load = (): SavedSources => {
    // 只有檔案不存在才是第一次使用；讀不到也當成空的話，下次存檔會蓋掉原本的來源與 key
    return readSaved(file, (text) => savedSources.parse(JSON.parse(text))) ?? { sources: [], defaultId: null, checks: {} };
  };
  const save = (data: SavedSources): void => {
    openDataRoot(root);
    const tmp = `${file}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, file);
  };
  const all = (d: SavedSources): StoredSource[] => [
    ...AGENTS.map((a) => d.sources.find((s) => s.id === a.id) ?? builtin(a)),
    ...d.sources.filter((s) => s.kind !== 'agent'),
  ];
  /** 換掉同一個來源，沒有就加在最後。 */
  const replaced = (d: SavedSources, next: StoredSource): StoredSource[] => [...d.sources.filter((s) => s.id !== next.id), next];
  const installed = (s: StoredSource): boolean => {
    const agent = agentById(s.id);
    return s.kind !== 'agent' || Boolean(agent && findAgent(agent));
  };
  const checkKey = (s: StoredSource): string => `${s.id}|${s.model}|${s.effort}`;
  const check = (d: SavedSources, s: StoredSource): CheckRecord | null => {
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
      return draftOf(old, input, root);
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
      const checks = Object.fromEntries(Object.entries(d.checks).filter(([k]) => !k.startsWith(`${id}|`)));
      save({ sources: d.sources.filter((x) => x.id !== id), defaultId: d.defaultId === id ? null : d.defaultId, checks });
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
        failed: now.flatMap(({ model, effort, record }) => (
          record.ok ? [] : [{ model, effort, items: failedItems(record).map((i) => i.id) }])),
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
