import { lookup, type Text } from '@/shared/text/index.ts';

/** API 沒收下一份教材的說法；不是教材本身的問題（例如連不到）時 null。items 是錯誤裡相關的教材。錯誤：無。副作用：無。 */
export function whyRefused(code: string, items: { reason: string }[], { materials: t }: Text): string | null {
  if (code === 'unreadable_by_teacher') return lookup(t.unreadable, items[0]?.reason ?? null) ?? null;
  const { unsupported, too_big, broken, empty_file, encrypted, over_limit, too_long, bad_url } = t;
  return lookup({ unsupported, too_big, broken, empty_file, encrypted, over_limit, too_long, bad_url }, code) ?? null;
}
