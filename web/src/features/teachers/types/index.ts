import type { ApiProvider, SourceView } from '@lib/shared/lesson.ts';

/** 選好的來源、模型與強度；模型空白是用它自己的預設，強度空白是不指定。 */
export interface Picked { sourceId: string; model: string; effort: string }

export type SourceKind = SourceView['kind'];

/** 設定表單的欄位。參數與資料夾一行一個；key 與參數空白代表沿用已存的。 */
export interface SourceFields {
  name: string; model: string; effort: string; maxChars: string;
  file: string; args: string; clearArgs: boolean; folders: string;
  provider: ApiProvider; baseUrl: string; key: string; clearKey: boolean;
}
