// Antigravity 回答的模型清單：一行一個「編號、Tab、名稱」，強度寫在編號最後面。
import type { ModelOption } from '../../../../shared/lesson.ts';
import { presetModel } from '../common/models.ts';

const EFFORT_ORDER = ['', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'];

/** 同一個模型的各種強度收成一項。看不懂時 null。 */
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
