// 生圖服務的 adapter：只有這支檔連外部的生圖 API。
// 模型與端點可用環境變數換掉（測試指到假服務）；錯誤訊息不含 key。

const DEFAULT_MODEL = 'gemini-nano-banana-3';
const DEFAULT_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent';
export const IMAGE_TIMEOUT_MS = 60_000;

/** 送一段完整的 prompt，回傳 {mimeType, data(Buffer)}；失敗丟 Error（逾時是 TimeoutError）。 */
export async function requestImage(prompt, key) {
  const model = process.env.WHITEBOARD_TUTOR_IMAGE_MODEL || DEFAULT_MODEL;
  const url = (process.env.WHITEBOARD_TUTOR_IMAGE_ENDPOINT || DEFAULT_ENDPOINT).replace('{model}', encodeURIComponent(model));
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseModalities: ['IMAGE'] } }),
    signal: AbortSignal.timeout(IMAGE_TIMEOUT_MS),
  });
  const text = await res.text();
  if (!res.ok) {
    let detail;
    try {
      detail = JSON.parse(text).error?.message ?? '';
    } catch {
      // 錯誤回應不是 JSON：附上開頭一段原文就好
      detail = text.slice(0, 200);
    }
    throw new Error(`生圖服務回 ${res.status}${detail ? `：${detail}` : ''}`);
  }
  const parts = JSON.parse(text).candidates?.[0]?.content?.parts ?? [];
  const img = parts.find((p) => p.inlineData?.data);
  if (!img) throw new Error('生圖服務的回應裡沒有圖');
  return { mimeType: img.inlineData.mimeType || 'image/png', data: Buffer.from(img.inlineData.data, 'base64') };
}
