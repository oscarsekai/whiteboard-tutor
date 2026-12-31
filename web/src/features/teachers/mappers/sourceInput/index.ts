import type { SourceView } from '@shared/lesson.ts';
import type { SourceInput } from '@/features/teachers/api/types.ts';
import type { SourceFields, SourceKind } from '@/features/teachers/types/index.ts';

const lines = (text: string): string[] => text.split('\n').filter((l) => l.trim() !== '');

/** 已存的設定變成表單；source 是 null 代表新增。key 與參數拿不到，一律空白。 */
export const toSourceFields = (source: SourceView | null): SourceFields => ({
  name: source?.name ?? '', model: source?.model ?? '', effort: source?.effort ?? '', maxChars: source?.maxChars?.toString() ?? '',
  file: '', args: '', clearArgs: false, folders: source?.command?.folders.join('\n') ?? '',
  provider: source?.api?.provider ?? 'anthropic', baseUrl: source?.api?.baseUrl ?? '', key: '', clearKey: false,
});

/** 表單變成要送出的設定。參數一行一個，前後的空白也是內容，不去掉。 */
export function toSourceInput(kind: SourceKind, f: SourceFields): SourceInput {
  const common = { model: f.model, effort: f.effort };
  if (kind === 'agent') return common;
  const named = { ...common, kind, name: f.name, maxChars: f.maxChars.trim() ? Number(f.maxChars) : null };
  if (kind === 'command')
    return {
      ...named,
      command: {
        ...(f.file.trim() ? { file: f.file } : {}),
        ...(f.clearArgs ? { args: [] } : f.args ? { args: lines(f.args) } : {}),
        folders: lines(f.folders),
      },
    };
  return {
    ...named,
    api: {
      provider: f.provider,
      baseUrl: f.provider === 'compatible' ? f.baseUrl : '',
      ...(f.clearKey && f.provider === 'compatible' ? { key: '' } : f.key ? { key: f.key } : {}),
    },
  };
}
