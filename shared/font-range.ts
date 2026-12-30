// 字型檔管哪些字：複習包（Node）與互動圖（瀏覽器）挑字型檔時共用。純函式。

/** 這個 unicode-range（例如 `U+3401,U+3d18-3d19`）裡有沒有 text 用到的字；沒寫範圍的一律算有，看不懂的那一段當成沒有。不丟錯，副作用：無。 */
export function rangeCovers(range: string | undefined, text: string): boolean {
  if (!range) return true;
  const points = [...text].map((c) => c.codePointAt(0) ?? 0);
  return range.split(',').some((part) => {
    const [from, to = from] = part.trim().slice(2).split('-').map((n) => Number.parseInt(n, 16));
    return points.some((p) => p >= from && p <= to);
  });
}
