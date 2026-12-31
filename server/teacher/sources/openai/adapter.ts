import { createOpenAI } from '@ai-sdk/openai';
import type { Api } from '../common/api-adapter.ts';

export const openai: Api = {
  url: 'https://api.openai.com/v1',
  maxChars: 180_000,
  connect({ key, baseURL, model, effort }) {
    const p = createOpenAI({ apiKey: key, baseURL });
    return {
      model: p(model),
      // 搜尋工具只說部分模型會打開網頁，不保證，所以不算打得開網址
      tools: { web_search: p.tools.webSearch({}) },
      // 套件不認得的模型會默默丟掉思考強度，所以明講；摘要用不到，而且有的帳號沒有權限要
      options: effort ? { openai: { reasoningEffort: effort, forceReasoning: true, reasoningSummary: null } } : undefined,
    };
  },
};
