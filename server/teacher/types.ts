// 老師來源與一次呼叫的共用型別。
import type { CheckCommand } from '../../shared/board/turn.ts';
import type { ApiProvider } from '../../shared/lesson.ts';

export type SourceKind = 'agent' | 'command' | 'api';
export type AgentId = 'claude' | 'codex' | 'agy';
export type Provider = ApiProvider;

/** 存在設定檔裡的一個來源；含 key 與指令參數，不能直接回給網頁。 */
export interface StoredSource {
  id: string;
  kind: SourceKind;
  name: string;
  model: string;
  effort: string;
  /** 學習者填的長度上限（字）；null 代表沒填。 */
  maxChars: number | null;
  command?: { file: string; args: string[]; folders: string[]; place: string | null };
  api?: { provider: Provider; baseUrl: string; key: string };
}

export interface TeacherImage { mimeType: string; data: Buffer }

export interface TeacherCall { prompt: string; images: TeacherImage[] }

/** 老師一次呼叫裡陸續發生的事。 */
export type TeacherEvent =
  | { type: 'text'; text: string }
  /** 真的搜尋過，或打開過網頁；urls 是搜尋結果或打開的網址。 */
  | { type: 'web'; action: 'search' | 'open'; urls: string[] }
  /** 有動靜（例如開始搜尋），只用來判斷有沒有卡住。 */
  | { type: 'activity' }
  /** 事件紀錄裡有成功的讀檔、寫檔或跑指令，或開始叫外掛。runLocal 送出這件事之後就停掉整個程式。 */
  | { type: 'forbidden_tool'; name: string };

export type FailureCode = 'login' | 'quota' | 'model' | 'network' | 'start' | 'lock' | 'crashed' | 'too_long' | 'check_failed' | 'tool';

/** 老師沒辦法完成這次呼叫。detail 是程式最後的訊息，已經去掉 key。 */
export class TeacherFailure extends Error {
  code: FailureCode;
  detail: string;
  constructor(code: FailureCode, detail = '') {
    super(`${code}${detail ? `: ${detail}` : ''}`);
    this.code = code;
    this.detail = detail;
  }
}

/** 首頁啟動時交進來的。 */
export interface TeacherOptions {
  hasImageKey(): boolean;
  /** 檢查一條白板指令；格式測試用，跟上課時同一份。 */
  checkCommand: CheckCommand;
  /** 測試一項最長多久。 */
  checkMs: number;
  /** 問模型清單最多等多久。 */
  modelsMs: number;
  /** 試講的一句最多講多久，不含檢查。 */
  voiceMs: number;
}
