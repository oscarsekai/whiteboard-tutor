// Claude Code 回答的模型清單：開啟對話時的回應裡有，一行一個 JSON。
import type { ModelOption } from '../../../../shared/lesson.ts';
import { levelsOf } from '../../../../shared/teacher-options.ts';
import { isJson, parseJson, rows, str, texts, type Json } from '../common/json.ts';
import { presetModel } from '../common/models.ts';

/** 在檔案鎖裡問，名稱只有「Big」、沒有版本號；完整的模型編號看得出是哪一版時補上。 */
function nameOf(m: Json): string {
  const name = str(m.displayName) || str(m.value);
  const [, family, major, minor] = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$/.exec(str(m.resolvedModel)) ?? [];
  return family === name.toLowerCase() ? `${name} ${minor ? `${major}.${minor}` : major}` : name;
}

/** 看不懂或還沒回答完時 null。 */
export function claudeModels(output: string): ModelOption[] | null {
  for (const line of output.split('\n')) {
    const answer = line.includes('"control_response"') ? parseJson(line)?.response : null;
    if (!isJson(answer) || !isJson(answer.response)) continue;
    const list = rows(answer.response.models).filter((m) => str(m.value));
    const preset = list.find((m) => m.value === 'default');
    const named = list.filter((m) => m !== preset);
    // 預設就是清單裡的某一個時，標在那一個上面，不另外列一項
    const real = named.find((m) => preset !== undefined && str(m.resolvedModel) && m.resolvedModel === preset.resolvedModel);
    if (!named.length) return null;
    const options = named.map((m) => (
      { name: nameOf(m), preset: m === real, levels: levelsOf(str(m.value), texts(m.supportedEffortLevels)) }));
    return [...(real ? [] : [presetModel()]), ...options];
  }
  return null;
}
