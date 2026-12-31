// 一家 AI 要寫明什麼。只宣告，不動手：找程式、檢查位置、上鎖、啟動、停止都由上一層做。模型 API 的在 common/api-adapter.ts。
import type { ModelOption } from '../../../shared/lesson.ts';
import type { StoredSource, TeacherEvent, TeacherImage } from '../types.ts';

/** 登入必要的檔案，逐項寫死。設定資料夾的其他東西（個人規則、放行規則、對話紀錄）都不開放。 */
export interface Login {
  readWrite: string[];
  /** 鎖裡的 at 就是真正的 to；at 相對於鎖裡的家目錄，to 要同時列在 readWrite。 */
  links: { at: string; to: string }[];
  /** macOS：更新登入時在登入檔旁邊建立的檔，用正規表示式寫死檔名。 */
  writePatterns?: string[];
  /** Linux：不准連的網域。 */
  blockedHosts?: string[];
}

export interface LaunchOptions {
  model: string; effort: string; prompt: string; images: TeacherImage[]; workDir: string;
  /** 學習者自己填的參數；內建的 agent 沒有。 */
  ownArgs: string[];
}
export interface Launch {
  args: string[];
  stdin: string;
  /** 要先寫進專用資料夾的檔案。 */
  files?: { name: string; data: Buffer }[];
}

/** 讀一行輸出；events 是這行發生的事，error 是這行回報的錯誤。log：認得出是這一家的事件，不是隨便一行 JSON。 */
export type Parsed = { events: TeacherEvent[]; error?: string; log?: boolean };

/** 怎麼問它有哪些模型。給了 stdin 的不會自己結束，讀得懂回答就停。read 看不懂或還沒回答完時回傳 null。 */
export interface AskModels { args: string[]; stdin?: string; read(output: string): ModelOption[] | null }

/** 在這台電腦上執行的：內建的 agent，與學習者自己填的指令。 */
export interface LocalSource {
  name: string;
  /** 可以選的思考強度；空的代表不支援。 */
  efforts: string[];
  /** 能收的長度（字）；null 是不知道。中文一個字大約 1–1.5 個 token，取保守值。 */
  maxChars: number | null;
  /** 有沒有辦法把圖片交給它；看不看得懂另外測。 */
  images: boolean;
  canSearch: boolean;
  /** 有沒有打開指定網頁的工具；只能搜尋的不算。 */
  canOpenUrls: boolean;
  /** 整回合寫完才一次送出。 */
  wholeTurn: boolean;
  /** 輸出是事件紀錄；不是的話，標準輸出就是結果。 */
  hasLog: boolean;
  launch(o: LaunchOptions): Launch;
  parser(): (line: string) => Parsed;
}

export interface Agent extends LocalSource {
  id: string;
  /** 程式的名稱，在 PATH 裡找。 */
  command: string;
  /** 程式要自己在本機聽一個 port。 */
  listens: boolean;
  login(home: string): Login;
  /** 不是用套件管理工具裝、又不只一個檔時，安裝在哪個資料夾；認不出來時 null。 */
  installRoot?(file: string): string | null;
  /** 使用者的個人規則、放行規則、對話紀錄，相對於家目錄。鎖裡讀不到它們；`npm run check-teachers` 會真的去讀讀看。 */
  personalFiles: string[];
  models: AskModels;
}

type SavedCommand = NonNullable<StoredSource['command']>;
export interface Command extends LocalSource {
  program(saved: SavedCommand): string;
  /** 開放讀寫的資料夾。 */
  folders(saved: SavedCommand): string[];
}
