import type { ApiProblem } from '@shared/lesson.ts';
import { PAGE_TOKEN_HEADER } from '@shared/page-token.ts';
import { pageToken } from './pageToken.ts';

/** 請求失敗。code 對應固定的在地化文字；reason 是 server 寫給學習者看的這一次的原因，只有固定文字說不清楚時才接在後面。 */
export class ApiError extends Error {
  code: string;
  status: number;
  reason: string;
  items: NonNullable<ApiProblem['error']['items']>;
  constructor(code: string, status: number, items: ApiError['items'] = [], reason = '') {
    super(code);
    this.code = code;
    this.status = status;
    this.items = items;
    this.reason = reason;
  }
}

/**
 * 前端對 server 的唯一出口。
 * 錯誤：一律丟 ApiError；連不到、被 signal 中止時 code 是 network。副作用：發出 HTTP 請求。
 */
export async function request<T>(
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  body?: object,
  signal?: AbortSignal,
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      signal,
      headers: { [PAGE_TOKEN_HEADER]: pageToken(), ...(body ? { 'content-type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new ApiError('network', 0);
  }
  const text = await res.text();
  if (res.ok) return JSON.parse(text || 'null');
  let problem: Partial<ApiProblem> = {};
  try {
    problem = JSON.parse(text);
  } catch {
    // 不是我們的錯誤格式：照沒有代碼處理
  }
  throw new ApiError(problem.error?.code ?? 'server_error', res.status, problem.error?.items, problem.error?.message);
}

/** 檔案的內容，轉成 JSON 裝得下的 base64。錯誤：讀不出來（檔案已經移走、選到資料夾）時丟 ApiError，code 是 broken。副作用：讀那個檔案。 */
export function readFileData(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? ''); // 空檔案的結果沒有逗號後面那一段
    reader.onerror = () => reject(new ApiError('broken', 0));
    reader.readAsDataURL(file);
  });
}

export interface StreamHandlers<T> { onMessage(message: T): void; onConnection(state: 'open' | 'lost' | 'refused'): void }

/**
 * 接 server 的推送；斷線時瀏覽器自己從最後收到的那一則接回來。回傳關閉函式。
 * 分頁在背景時不連線，切回來才從最後收到的那一則接上：瀏覽器對同一個網站最多 6 條連線，背景分頁都佔著的話整個網站會卡住。
 * 錯誤：不丟錯，用 onConnection 說明：lost 是斷線、正在重連，refused 是被拒絕、不會再連。副作用：分頁看得見時開著一條連線，直到關閉。
 */
export function openStream<T>(path: string, { onMessage, onConnection }: StreamHandlers<T>): () => void {
  let source: EventSource | null = null;
  let last = '';
  const disconnect = () => {
    source?.close();
    source = null;
  };
  const connect = () => {
    const opened = new EventSource(last ? `${path}?from=${encodeURIComponent(last)}` : path);
    source = opened;
    opened.onmessage = (e) => {
      last = e.lastEventId || last;
      onMessage(JSON.parse(e.data));
    };
    opened.onopen = () => onConnection('open');
    opened.onerror = () => onConnection(opened.readyState === EventSource.CLOSED ? 'refused' : 'lost');
  };
  const follow = () => {
    if (document.visibilityState === 'hidden') disconnect();
    else if (!source) connect();
  };
  document.addEventListener('visibilitychange', follow);
  follow();
  return () => {
    document.removeEventListener('visibilitychange', follow);
    disconnect();
  };
}

/** 錯誤的代碼；不是 ApiError 時 null。副作用：無。 */
export const errorCode = (e: unknown): string | null => (e instanceof ApiError ? e.code : null);
