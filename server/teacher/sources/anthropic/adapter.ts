import { createAnthropic } from '@ai-sdk/anthropic';
import type { Api } from '../common/api-adapter.ts';

export const anthropic: Api = {
  url: 'https://api.anthropic.com/v1',
  maxChars: 180_000,
  connect({ key, baseURL, model, effort }) {
    const p = createAnthropic({ apiKey: key, baseURL });
    return {
      model: p(model),
      tools: { web_search: p.tools.webSearch_20250305({ maxUses: 5 }), web_fetch: p.tools.webFetch_20250910({ maxUses: 5 }) },
      options: effort ? { anthropic: { effort } } : undefined,
    };
  },
};
