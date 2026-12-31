// 插圖的狀態（assets.json），與生圖服務的回應。
import { z } from 'zod';

const status = z.enum(['pending', 'ready', 'failed']);
const text = z.string().optional();
/** 一張插圖：ready 時 file 是圖檔名，failed 時 reason 是原因。 */
export const savedPicture = z.looseObject({
  status, file: text, mimeType: text, reason: text,
});
/** 一張插圖的狀態，型別從上面的格式產生。 */
export type SavedPicture = z.infer<typeof savedPicture>;
const orNothing = text.catch(undefined);
/** 同上，但狀態以外的欄位型別不對時當成沒給。錯誤：狀態看不懂時驗證不過。副作用：無。 */
export const readablePicture = z.looseObject({ status, file: orNothing, mimeType: orNothing, reason: orNothing });

const picturePart = z.looseObject({ inlineData: z.looseObject({ data: z.string().min(1), mimeType: z.string().optional() }) });
/** 生圖成功的回應；一張圖以外的部分（例如說明文字）略過。 */
export const imageReply = z.looseObject({
  candidates: z.tuple([z.looseObject({ content: z.looseObject({ parts: z.array(z.unknown()) }) })], z.unknown()),
}).transform((r) => r.candidates[0].content.parts.map((p) => picturePart.safeParse(p).data).find((p) => p)?.inlineData);
/** 生圖失敗的回應裡，說明原因的那一句；沒寫時是空字串。 */
export const imageFailure = z.looseObject({ error: z.looseObject({ message: z.unknown() }) })
  .transform(({ error: { message } }) => (message ? String(message) : ''));
