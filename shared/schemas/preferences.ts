// 偏好設定（preferences.json）：上次選的老師與介面語言。壞掉的那一項當成沒選過，另一項照用。
import { z } from 'zod';

const chosen = z.string().optional().catch(undefined);
/** 整個檔；不認得的欄位放行。 */
export const savedPreferences = z.looseObject({ tutor: chosen, language: chosen });
/** 偏好設定，型別從上面的格式產生。 */
export type SavedPreferences = z.infer<typeof savedPreferences>;
