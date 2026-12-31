// 相容 OpenAI 的服務共用的連線。沒有上網工具，也不支援思考強度。
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { Api } from './api-adapter.ts';

/** url 是官方網址；null 是由學習者填。 */
export const compatibleApi = (url: string | null): Api => ({
  url, maxChars: null,
  connect: ({ key, baseURL, model }) => ({
    model: createOpenAICompatible({ name: 'compatible', baseURL, ...(key ? { apiKey: key } : {}) })(model),
  }),
});
