// 學習者填的設定存下來會是什麼樣子；只檢查，不存。
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { isServiceUrl, PLACE_PROBLEMS, type PlaceProblem } from '../../shared/teacher-options.ts';
import type { SourceInput } from '../../shared/schemas/teacher-sources.ts';
import { commandProblem, openableFolder, programMoved } from './folders.ts';
import { realPlace } from './place.ts';
import { findOnPath } from './programs.ts';
import { SourceProblem } from './source-problem.ts';
import { COMMAND } from './sources/index.ts';
import type { StoredSource } from './types.ts';

const notAllowed = (name: string, reason: PlaceProblem) =>
  new SourceProblem('folder_not_allowed', `${name}：${PLACE_PROBLEMS[reason]}`, [{ name, reason }]);

/** 網頁拿不到已存的完整路徑，沒重填就沿用。root 是課程資料根目錄。 */
function commandOf(input: SourceInput, before: StoredSource['command'], root: string): StoredSource['command'] {
  const c = { ...before, ...input.command };
  const { file } = c;
  if (!file) throw new SourceProblem('invalid', '要填啟動指令');
  const folders = (c.folders ?? []).map((folder) => {
    const found = openableFolder(folder, root);
    if ('problem' in found) throw notAllowed(folder, found.problem);
    return found.place;
  });
  const program = path.isAbsolute(file) ? file : findOnPath(file);
  const found = program && fs.existsSync(program) ? program : null;
  // 同一個程式只是再存一次：老師在這之前換過的位置，不能當成學習者選的
  const problem = found && ((before?.place && before.file === file ? programMoved(found, before) : null) ?? commandProblem(found, root));
  if (found && problem) throw notAllowed(found, problem);
  return { file, args: c.args ?? [], folders, place: found && realPlace(found) };
}

function apiOf(input: SourceInput, before: StoredSource['api'], model: string): StoredSource['api'] {
  const a = input.api ?? before;
  if (!a) throw new SourceProblem('invalid', '要選是哪一家的 API');
  const own = a.provider === 'compatible';
  if (own && !isServiceUrl(a.baseUrl)) throw new SourceProblem('invalid', '網址要以 http:// 或 https:// 開頭，不含帳號密碼');
  if (!model) throw new SourceProblem('invalid', '要填模型名稱');
  const moved = before && (before.provider !== a.provider || before.baseUrl !== a.baseUrl);
  // 舊 key 不會送到新網址
  if (moved && a.key === undefined && before.key) throw new SourceProblem('key_required', '換了服務或網址，請重新填 key');
  const key = a.key ?? before?.key ?? '';
  if (!key && !own) throw new SourceProblem('key_required', '要填 API key');
  return { provider: a.provider, baseUrl: own ? a.baseUrl : '', key };
}

/** 新增（old 是 undefined）或修改之後的樣子；不能存的丟 SourceProblem。 */
export function draftOf(old: StoredSource | undefined, input: SourceInput, root: string): StoredSource {
  const kind = old?.kind ?? input.kind;
  if (!kind || (!old && kind === 'agent')) throw new SourceProblem('invalid', '要說明是哪一種來源');
  const next: StoredSource = {
    id: old?.id ?? `${kind}-${crypto.randomUUID().slice(0, 8)}`, kind,
    name: input.name || old?.name || (kind === 'command' ? COMMAND.name : '模型 API'),
    model: input.model ?? old?.model ?? '', effort: input.effort ?? old?.effort ?? '',
    maxChars: input.maxChars === undefined ? old?.maxChars ?? null : input.maxChars,
  };
  if (kind === 'agent') next.name = old?.name ?? next.name;
  if (kind === 'command') next.command = commandOf(input, old?.command, root);
  if (kind === 'api') next.api = apiOf(input, old?.api, next.model);
  return next;
}
