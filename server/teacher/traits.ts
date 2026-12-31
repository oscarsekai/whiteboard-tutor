// 一個來源能做什麼：照它是哪一種，從那一家寫明的東西查出來。
import { PROVIDERS } from '../../shared/providers.ts';
import { webTools } from './api-adapter.ts';
import { agentById, APIS, COMMAND } from './sources/index.ts';
import type { LocalSource } from './sources/source.ts';
import type { StoredSource } from './types.ts';

export interface Traits {
  /** 可以選的思考強度；空的代表不支援。 */
  efforts: string[];
  /** 最多收多少字。 */
  maxChars: number;
  /** 有沒有辦法把圖片交給它；看不看得懂另外測。 */
  images: boolean;
  search: boolean;
  openUrls: boolean;
  wholeTurn: boolean;
}

/** 查不到長度、學習者也沒填的來源。 */
const UNKNOWN_MAX_CHARS = 30_000;

/** 在這台電腦上執行的那幾種；模型 API 是 undefined。 */
export const localSource = (s: StoredSource): LocalSource | undefined =>
  (s.kind === 'agent' ? agentById(s.id) : s.kind === 'command' ? COMMAND : undefined);

export function traitsOf(s: StoredSource): Traits {
  const local = localSource(s);
  if (local) {
    const { efforts, maxChars, images, searches, opensUrls, wholeTurn } = local;
    return { efforts, maxChars: s.maxChars || (maxChars ?? UNKNOWN_MAX_CHARS), images, search: searches, openUrls: opensUrls, wholeTurn };
  }
  const provider = s.api?.provider;
  return {
    efforts: provider ? PROVIDERS[provider].efforts : [],
    maxChars: s.maxChars || ((provider && APIS[provider].maxChars) ?? UNKNOWN_MAX_CHARS),
    images: s.kind === 'api', wholeTurn: false,
    ...(provider ? webTools(provider) : { search: false, openUrls: false }),
  };
}
