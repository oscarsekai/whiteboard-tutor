import type { ApiProvider } from '@lib/shared/lesson.ts';

/** 要存的設定。沒給的欄位沿用已存的；key 給空字串、參數給空陣列代表清除。 */
export interface SourceInput {
  kind?: 'agent' | 'command' | 'api'; name?: string; model?: string; effort?: string; maxChars?: number | null;
  command?: { file?: string; args?: string[]; folders?: string[] };
  api?: { provider: ApiProvider; baseUrl: string; key?: string };
}
