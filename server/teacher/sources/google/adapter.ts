import { createGoogleGenerativeAI } from '@ai-sdk/google';
import type { Api } from '../common/api-adapter.ts';

export const google: Api = {
  url: 'https://generativelanguage.googleapis.com/v1beta',
  maxChars: 400_000,
  connect({ key, baseURL, model, effort }) {
    const p = createGoogleGenerativeAI({ apiKey: key, baseURL });
    return {
      model: p(model),
      tools: { google_search: p.tools.googleSearch({}), url_context: p.tools.urlContext({}) },
      options: effort ? { google: { thinkingConfig: { thinkingLevel: effort } } } : undefined,
    };
  },
};
