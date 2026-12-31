// Codex 回答的模型清單：整份 JSON。
import type { ModelOption } from '../../../../shared/lesson.ts';
import { levelsOf } from '../../../../shared/teacher-options.ts';
import { parseJson, rows, str } from '../common/json.ts';
import { presetModel } from '../common/models.ts';

/** 沒有標 list 的是它內部用的。看不懂時 null。 */
export function codexModels(output: string): ModelOption[] | null {
  const list = rows(parseJson(output)?.models).filter((m) => m.visibility === 'list' && str(m.slug));
  if (!list.length) return null;
  return [presetModel(), ...list.map((m) => {
    const efforts = rows(m.supported_reasoning_levels).map((l) => str(l.effort)).filter(Boolean);
    return { name: str(m.display_name) || str(m.slug), preset: false, levels: levelsOf(str(m.slug), efforts) };
  })];
}
