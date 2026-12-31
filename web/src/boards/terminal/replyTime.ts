// 老師大約多久會回：最近 5 次實際秒數的中位數，記在瀏覽器裡；還沒有紀錄時先估 20 秒。
const KEY = 'whiteboard-tutor:reply-seconds';

function recent(): number[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    return Array.isArray(list) ? list.filter((n) => Number.isFinite(n) && n > 0) : [];
  } catch {
    return [];
  }
}

export function openReplyTime() {
  let sentAt: number | null = null;
  return {
    /** 估計要等幾秒。 */
    estimate(): number {
      const list = recent().sort((a, b) => a - b);
      return Math.round(list[Math.floor(list.length / 2)] ?? 20);
    },
    /** 剛送出，開始計時；timed 是 false 時這次不算。 */
    sent(timed: boolean): void { sentAt = timed ? Date.now() : null; },
    /** 沒送成，這次不算。 */
    cancel(): void { sentAt = null; },
    /** 老師回應了，記下這次等了多久。 */
    answered(): void {
      if (sentAt === null) return;
      const sec = Math.max(1, Math.round((Date.now() - sentAt) / 1000));
      sentAt = null;
      if (sec > 180) return; // 老師那邊停住過，不拿來估
      try {
        localStorage.setItem(KEY, JSON.stringify([...recent(), sec].slice(-5)));
      } catch {
        // 存不了就用預設估計
      }
    },
  };
}
