// 偏好設定（preferences.json）：上次選的老師與介面語言。壞掉的那一項當成沒選過，另一項照用。
import { z } from 'zod';

const chosen = z.string().optional().catch(undefined);
export const savedPreferences = z.looseObject({ tutor: chosen, language: chosen });
export type SavedPreferences = z.infer<typeof savedPreferences>;
