import { useCallback, useRef, useState } from 'react';
import { ApiError } from '@/api/client.ts';
import { toUnreadable } from '@/features/classroom/mappers/unreadable/index.ts';
import { useText } from '@/shared/language/index.ts';

/** 先照沒確認過的送；server 說老師讀不到一些教材時問學習者，要繼續才再送一次。 */
export type Confirming = <T>(run: (confirmed: boolean) => Promise<T>) => Promise<T>;

/**
 * 接續終端機的課時，老師讀不到的教材要學習者知道才繼續。
 * - loading：不適用，等學習者回答時 asking 不是 null。
 * - 錯誤：confirming 照樣丟出 run 的 ApiError；學習者不繼續時丟的是 code 為 confirm 的那個。
 * - 空資料：asking 是 null，沒有要問的。
 * 副作用：無。confirming 是穩定的參考。
 */
export function useUnreadable() {
  const t = useText();
  const [asking, setAsking] = useState<{ items: ApiError['items']; answer(goOn: boolean): void } | null>(null);
  const pending = useRef<Promise<boolean> | null>(null);
  const confirming = useCallback<Confirming>(async (run) => {
    try {
      return await run(false);
    } catch (e) {
      if (!(e instanceof ApiError) || e.code !== 'confirm') throw e;
      // 匯入與發問可能同時在等，問的是同一批教材：只問一次，兩邊用同一個回答
      pending.current ??= new Promise<boolean>((answer) => setAsking({ items: e.items, answer })).finally(() => {
        pending.current = null;
        setAsking(null);
      });
      const goOn = await pending.current;
      if (!goOn) throw e;
      return run(true);
    }
  }, []);
  return { asking: asking && { materials: toUnreadable(asking.items, t), answer: asking.answer }, confirming };
}
