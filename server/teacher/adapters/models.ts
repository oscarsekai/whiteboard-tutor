// 模型 API 的 adapter：只有這支檔連各家的模型服務。老師拿不到讀檔工具，上網查用各家自己的搜尋。
import { createAnthropic } from '@ai-sdk/anthropic';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createOpenAI } from '@ai-sdk/openai';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { APICallError, RetryError, streamText, type LanguageModel, type ToolSet } from 'ai';
import { cleanDetail, failureFrom } from '../failure.ts';
import { TeacherFailure, type Provider, type StoredSource, type TeacherCall, type TeacherEvent } from '../types.ts';
import { urlsIn } from '../../../shared/urls.ts';

/** 一律明講網址：沒給的話套件會照 ANTHROPIC_BASE_URL、OPENAI_BASE_URL，把 key 送到學習者沒選的地方。 */
const OFFICIAL: Record<Exclude<Provider, 'compatible'>, string> = {
  anthropic: 'https://api.anthropic.com/v1', openai: 'https://api.openai.com/v1', google: 'https://generativelanguage.googleapis.com/v1beta', openrouter: 'https://openrouter.ai/api/v1',
};

/** WHITEBOARD_TUTOR_ANTHROPIC_URL 這類是測試用的：把一家的服務換成假的。 */
const endpoint = (p: Exclude<Provider, 'compatible'>): string => process.env[`WHITEBOARD_TUTOR_${p.toUpperCase()}_URL`] || OFFICIAL[p];

interface Connection { model: LanguageModel; tools?: ToolSet; options?: NonNullable<Parameters<typeof streamText>[0]['providerOptions']> }

function connect(source: StoredSource): Connection {
  const { provider, key, baseUrl } = source.api ?? { provider: 'compatible' as const, key: '', baseUrl: '' };
  const { model, effort } = source;
  switch (provider) {
    case 'anthropic': {
      const p = createAnthropic({ apiKey: key, baseURL: endpoint(provider) });
      return { model: p(model), tools: { web_search: p.tools.webSearch_20250305({ maxUses: 5 }), web_fetch: p.tools.webFetch_20250910({ maxUses: 5 }) }, options: effort ? { anthropic: { effort } } : undefined };
    }
    case 'openai': {
      const p = createOpenAI({ apiKey: key, baseURL: endpoint(provider) });
      // 套件不認得的模型會默默丟掉思考強度，所以明講；摘要用不到，而且有的帳號沒有權限要
      return { model: p(model), tools: { web_search: p.tools.webSearch({}) }, options: effort ? { openai: { reasoningEffort: effort, forceReasoning: true, reasoningSummary: null } } : undefined };
    }
    case 'google': {
      const p = createGoogleGenerativeAI({ apiKey: key, baseURL: endpoint(provider) });
      return { model: p(model), tools: { google_search: p.tools.googleSearch({}), url_context: p.tools.urlContext({}) }, options: effort ? { google: { thinkingConfig: { thinkingLevel: effort } } } : undefined };
    }
    default: {
      const p = createOpenAICompatible({ name: 'compatible', baseURL: provider === 'openrouter' ? endpoint(provider) : baseUrl, ...(key ? { apiKey: key } : {}) });
      return { model: p(model) };
    }
  }
}

function failure(e: unknown, secrets: string[]): TeacherFailure {
  const cause = RetryError.isInstance(e) ? e.lastError : e;
  if (APICallError.isInstance(cause)) {
    const detail = cleanDetail(cause.responseBody || cause.message, secrets);
    if (cause.statusCode === 401 || cause.statusCode === 403) return new TeacherFailure('login', detail);
    if (cause.statusCode === 429 || cause.statusCode === 402) return new TeacherFailure('quota', detail);
    if (cause.statusCode === 404) return new TeacherFailure('model', detail);
    if (cause.statusCode === undefined) return new TeacherFailure('network', detail);
    return failureFrom(cause.responseBody || cause.message, secrets);
  }
  return failureFrom(cause instanceof Error ? cause.message : String(cause), secrets);
}

/** 呼叫一次模型 API，逐段吐出文字與上網紀錄。失敗丟 TeacherFailure；中止時安靜結束。 */
export async function* runModel(source: StoredSource, call: TeacherCall, signal: AbortSignal): AsyncGenerator<TeacherEvent> {
  const secrets = [source.api?.key ?? ''];
  try {
    const { model, tools, options } = connect(source);
    const result = streamText({
      model, abortSignal: signal, maxRetries: 1, onError: () => {}, // 錯誤從串流裡收，不讓套件印到 stderr
      ...(tools ? { tools } : {}), ...(options ? { providerOptions: options } : {}),
      messages: [{ role: 'user', content: [{ type: 'text', text: call.prompt }, ...call.images.map((i) => ({ type: 'file' as const, data: i.data, mediaType: i.mimeType }))] }],
    });
    for await (const part of result.stream) {
      if (signal.aborted) return;
      if (part.type === 'text-delta') yield { type: 'text', text: part.text };
      else if (part.type === 'text-start') yield { type: 'text', text: '\n' };
      else if (part.type === 'error') throw part.error;
      else if (part.type === 'tool-result') yield { type: 'web', action: /fetch|url_context/.test(part.toolName) ? 'open' : 'search', urls: urlsIn(part.output) };
      else if (part.type === 'source' && part.sourceType === 'url') yield { type: 'web', action: 'search', urls: [part.url] };
      else yield { type: 'activity' };
    }
  } catch (e) {
    if (signal.aborted) return;
    throw failure(e, secrets);
  }
}
