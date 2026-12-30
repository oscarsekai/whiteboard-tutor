import type { ApiProblem } from '@lib/shared/lesson.ts';
import { lookup, type Text } from '@/shared/text/index.ts';

/** 老師讀不到的教材，一份一行。 */
export const toUnreadable = (items: NonNullable<ApiProblem['error']['items']>, { materials: t }: Text): string[] => items.map((i) => t.unreadableItem(i.name, lookup(t.unreadableShort, i.reason) ?? t.unreadableDefault));
