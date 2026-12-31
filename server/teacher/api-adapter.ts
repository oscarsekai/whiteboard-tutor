// 呼叫模型 API：五家共用的部分，各家怎麼連線在 sources/。老師拿不到讀檔工具，上網查用各家自己的搜尋。
import { APICallError, RetryError, streamText } from 'ai';
import type { ApiProvider } from '../../shared/providers.ts';
import { urlsIn } from '../../shared/urls.ts';
import { cleanDetail, failureFrom } from './failure.ts';
import { APIS } from './sources/index.ts';
import { TeacherFailure, type StoredSource, type TeacherCall, type TeacherEvent } from './types.ts';

/** 這個工具會不會打開網頁；其他的是搜尋。 */
const opensPages = (tool: string): boolean => /fetch|url_context/.test(tool);

/** 這一家能不能上網查、打不打得開指定的網址：看連線實際給了哪些工具。錯誤：無。副作用：無，不會連線。 */
export function webTools(provider: ApiProvider): { canSearch: boolean; canOpenUrls: boolean } {
  const { url, connect } = APIS[provider];
  const tools = Object.keys(connect({ key: '', baseURL: url ?? '', model: '', effort: '' }).tools ?? {});
  return { canSearch: tools.some((t) => !opensPages(t)), canOpenUrls: tools.some(opensPages) };
}

function connect({ api, model, effort }: StoredSource) {
  const { provider, key, baseUrl } = api ?? { provider: 'compatible' as const, key: '', baseUrl: '' };
  const { url, connect: open } = APIS[provider];
  // WHITEBOARD_TUTOR_ANTHROPIC_URL 這類是測試用的：把一家的服務換成假的
  const official = url && (process.env[`WHITEBOARD_TUTOR_${provider.toUpperCase()}_URL`] || url);
  return open({ key, baseURL: official ?? baseUrl, model, effort });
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
    const images = call.images.map((i) => ({ type: 'file' as const, data: i.data, mediaType: i.mimeType }));
    const result = streamText({
      model, abortSignal: signal, maxRetries: 1, onError: () => {}, // 錯誤從串流裡收，不讓套件印到 stderr
      ...(tools ? { tools } : {}), ...(options ? { providerOptions: options } : {}),
      messages: [{ role: 'user', content: [{ type: 'text', text: call.prompt }, ...images] }],
    });
    for await (const part of result.stream) {
      if (signal.aborted) return;
      if (part.type === 'text-delta') yield { type: 'text', text: part.text };
      else if (part.type === 'text-start') yield { type: 'text', text: '\n' };
      else if (part.type === 'error') throw part.error;
      else if (part.type === 'tool-result') {
        yield { type: 'web', action: opensPages(part.toolName) ? 'open' : 'search', urls: urlsIn(part.output) };
      } else if (part.type === 'source' && part.sourceType === 'url') yield { type: 'web', action: 'search', urls: [part.url] };
      else yield { type: 'activity' };
    }
  } catch (e) {
    if (signal.aborted) return;
    throw failure(e, secrets);
  }
}
