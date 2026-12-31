import type { SourceView } from '@shared/lesson.ts';
import { isServiceUrl, MAX_CHARS_RANGE } from '@shared/teacher-options.ts';
import type { SourceFields, SourceKind } from '@/features/teachers/types/index.ts';
import type { Text } from '@/shared/text/index.ts';

/** 還差什麼才能存；都填好時 null。source 是 null 代表新增。 */
export function missingField(
  kind: SourceKind,
  f: SourceFields,
  source: SourceView | null,
  { teachers: { missing: t } }: Text,
): string | null {
  const chars = Number(f.maxChars);
  if (f.maxChars.trim() && !(Number.isInteger(chars) && chars >= MAX_CHARS_RANGE.min && chars <= MAX_CHARS_RANGE.max))
    return t.maxChars(MAX_CHARS_RANGE.min, MAX_CHARS_RANGE.max);
  if (kind === 'command' && !source && !f.file.trim()) return t.program;
  if (kind !== 'api') return null;
  const compatible = f.provider === 'compatible';
  if (compatible && !isServiceUrl(f.baseUrl.trim())) return t.url;
  if (!f.model.trim()) return t.model;
  const moved = source?.api && (source.api.provider !== f.provider || source.api.baseUrl !== (compatible ? f.baseUrl.trim() : ''));
  if (moved && source.api?.hasKey && !f.key && !(compatible && f.clearKey)) return t.keyAgain;
  if (!compatible && !f.key && !source?.api?.hasKey) return t.key;
  return null;
}
