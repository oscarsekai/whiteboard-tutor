// 教材的資訊；內容另外存在教材資料夾。
import { z } from 'zod';

/** 一份教材。kind 是 images 的也可能同時有文字（部分頁面掃描的 PDF）。 */
export const material = z.object({
  id: z.string(), kind: z.enum(['text', 'images', 'url']), name: z.string(), url: z.string().optional(),
  chars: z.number(), images: z.number(), at: z.string(),
});
/** 一份教材，型別從上面的格式產生。 */
export type Material = z.infer<typeof material>;

/** 教材資料夾裡的 meta.json：多記了轉好的圖片是哪幾個檔。 */
export const savedMaterial = material.extend({ files: z.array(z.object({ file: z.string(), mimeType: z.string() })) });
/** 存起來的教材，型別從上面的格式產生。 */
export type SavedMaterial = z.infer<typeof savedMaterial>;
