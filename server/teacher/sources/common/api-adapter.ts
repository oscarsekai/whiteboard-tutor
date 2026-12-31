// 一家模型 API 要寫明什麼。它的 SDK 只能在檔名含 adapter 的檔用。
import type { LanguageModel, streamText, ToolSet } from 'ai';

export interface ConnectOptions { key: string; baseURL: string; model: string; effort: string }

/**
 * tools 是給它的上網工具。能不能搜尋、打不打得開網址，由這裡給了哪些工具推出（上一層 api-adapter.ts 的 webTools）：
 * 名稱含 fetch 或 url_context 的算打開網頁，其他都算搜尋。名稱不是這樣的新工具，要一起改那邊的判斷。
 */
export interface Connection {
  model: LanguageModel;
  tools?: ToolSet;
  options?: NonNullable<Parameters<typeof streamText>[0]['providerOptions']>;
}

export interface Api {
  /** 官方網址；null 是由學習者填。一律明講：沒給的話套件會照 ANTHROPIC_BASE_URL 這類環境變數，把 key 送到學習者沒選的地方。 */
  url: string | null;
  /** 能收的長度（字）；null 是不知道，照模型而定。 */
  maxChars: number | null;
  /** 只準備好連線，還沒有送出東西；key 與網址是空的也不能丟錯。 */
  connect(o: ConnectOptions): Connection;
}
