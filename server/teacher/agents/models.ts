// 三家回答模型清單的格式。看不懂或還沒回答完時都回傳 null。
import type { ModelOption } from '../../../shared/lesson.ts';
import { levelsOf, PRESET_NAME } from '../../../shared/teacher-options.ts';

type Json = Record<string, unknown>;
const isJson = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const rows = (v: unknown): Json[] => (Array.isArray(v) ? v.filter(isJson) : []);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const texts = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);
function parse(text: string): Json | null {
  try {
    const v: unknown = JSON.parse(text);
    return isJson(v) ? v : null;
  } catch {
    return null;
  }
}

const EFFORT_ORDER = ['', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'];
/** 用它自己的預設。 */
const presetModel = (): ModelOption => ({ name: PRESET_NAME, preset: true, levels: levelsOf('', []) });

/** 在檔案鎖裡問，名稱只有「Big」、沒有版本號；完整的模型編號看得出是哪一版時補上。 */
function claudeName(m: Json): string {
  const name = str(m.displayName) || str(m.value);
  const [, family, major, minor] = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$/.exec(str(m.resolvedModel)) ?? [];
  return family === name.toLowerCase() ? `${name} ${minor ? `${major}.${minor}` : major}` : name;
}

/** Claude Code：開啟對話時的回應裡有清單，一行一個 JSON。 */
export function claudeModels(output: string): ModelOption[] | null {
  for (const line of output.split('\n')) {
    const answer = line.includes('"control_response"') ? parse(line)?.response : null;
    if (!isJson(answer) || !isJson(answer.response)) continue;
    const list = rows(answer.response.models).filter((m) => str(m.value));
    const preset = list.find((m) => m.value === 'default');
    const named = list.filter((m) => m !== preset);
    // 預設就是清單裡的某一個時，標在那一個上面，不另外列一項
    const real = named.find((m) => preset !== undefined && str(m.resolvedModel) && m.resolvedModel === preset.resolvedModel);
    if (!named.length) return null;
    return [...(real ? [] : [presetModel()]), ...named.map((m) => ({ name: claudeName(m), preset: m === real, levels: levelsOf(str(m.value), texts(m.supportedEffortLevels)) }))];
  }
  return null;
}

/** Codex：整份 JSON；沒有標 list 的是它內部用的。 */
export function codexModels(output: string): ModelOption[] | null {
  const list = rows(parse(output)?.models).filter((m) => m.visibility === 'list' && str(m.slug));
  if (!list.length) return null;
  return [presetModel(), ...list.map((m) => ({ name: str(m.display_name) || str(m.slug), preset: false, levels: levelsOf(str(m.slug), rows(m.supported_reasoning_levels).map((l) => str(l.effort)).filter(Boolean)) }))];
}

/** Antigravity：一行一個「編號、Tab、名稱」，強度寫在編號最後面；同一個模型的收成一項。 */
export function agyModels(output: string): ModelOption[] | null {
  const found = new Map<string, ModelOption>();
  for (const line of output.split('\n')) {
    const [id, name] = line.split('\t').map((t) => t.trim());
    if (!id || !name) continue;
    const effort = /-(low|medium|high|xhigh)$/.exec(id)?.[1] ?? '';
    const base = effort ? id.slice(0, -effort.length - 1) : id;
    const option = found.get(base) ?? { name: effort ? name.replace(/\s*\([^)]*\)$/, '') : name, preset: false, levels: [] };
    option.levels.push({ id: effort, model: id, effort: '' });
    found.set(base, option);
  }
  if (!found.size) return null;
  for (const o of found.values()) o.levels.sort((a, b) => EFFORT_ORDER.indexOf(a.id) - EFFORT_ORDER.indexOf(b.id));
  return [presetModel(), ...found.values()];
}
