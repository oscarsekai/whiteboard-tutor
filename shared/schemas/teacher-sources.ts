// AI 設定：設定檔裡存的，與網頁送來要存的。
import { z } from 'zod';
import { PROVIDER_IDS } from '../providers.ts';
import { MAX_CHARS_RANGE } from '../teacher-options.ts';

const sourceKind = z.enum(['agent', 'command', 'api']);
const apiProvider = z.enum(PROVIDER_IDS);

const storedSource = z.object({
  id: z.string(), kind: sourceKind, name: z.string(), model: z.string(), effort: z.string(),
  maxChars: z.number().int().positive().nullable(),
  command: z.object({
    file: z.string(), args: z.array(z.string()), folders: z.array(z.string()), place: z.string().nullable().default(null),
  }).optional(),
  api: z.object({ provider: apiProvider, baseUrl: z.string(), key: z.string() }).optional(),
});

const checkItemId = z.enum(['start', 'lock', 'tools', 'format', 'vision']);
/** 測試有哪幾項，型別從上面的格式產生。 */
export type CheckItemId = z.infer<typeof checkItemId>;
/** 測試的一項。code 是老師沒辦法完成時的原因（login、quota 等），不是這種失敗時 null；detail 是細節或程式最後的訊息。 */
const checkItem = z.object({ id: checkItemId, ok: z.boolean(), code: z.string().nullable().default(null), detail: z.string() });
/** 一項測試的結果，型別從上面的格式產生。 */
export type CheckItem = z.infer<typeof checkItem>;
const checkRecord = z.object({
  fingerprint: z.string(), at: z.string(), ok: z.boolean(), images: z.boolean(), items: z.array(checkItem),
  firstCommandSeconds: z.number().nullable(),
});
/** 一次測試的結果，型別從上面的格式產生。 */
export type CheckRecord = z.infer<typeof checkRecord>;

/** 整份設定檔。 */
export const savedSources = z.object({
  sources: z.array(storedSource), defaultId: z.string().nullable(), checks: z.record(z.string(), checkRecord),
});
/** 整份 AI 設定，型別從上面的格式產生。 */
export type SavedSources = z.infer<typeof savedSources>;

/** 網頁送來要存的設定；沒給的欄位沿用已存的，key 給空字串、參數給空陣列代表清除。 */
export const sourceInput = z.object({
  kind: sourceKind.optional(),
  name: z.string().trim().max(60).optional(),
  model: z.string().trim().max(200).optional(),
  effort: z.string().trim().max(20).optional(),
  maxChars: z.number().int().min(MAX_CHARS_RANGE.min).max(MAX_CHARS_RANGE.max).nullable().optional(),
  command: z.object({
    file: z.string().trim().min(1).optional(), args: z.array(z.string()).optional(),
    folders: z.array(z.string().trim().min(1)).optional(),
  }).optional(),
  api: z.object({ provider: apiProvider, baseUrl: z.string().trim().default(''), key: z.string().trim().optional() }).optional(),
});
/** 網頁送來的設定，型別從上面的格式產生。 */
export type SourceInput = z.infer<typeof sourceInput>;
