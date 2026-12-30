// 首頁 server 與網頁共用的課程資料形狀。只有型別。

/** 介面與課程的語言。 */
export type { Language } from './rules.ts';
import type { Language } from './rules.ts';

/** 存檔裡的一條白板指令：turn 是第幾回合，n 是回合內第幾條（從 0 開始），closing 是不是收尾回合。 */
export interface BoardCommand { do: string; turn: number; n: number; closing?: boolean; [field: string]: unknown }

export type LessonPhase = 'preparing' | 'not_ready' | 'writing' | 'ready' | 'interrupted' | 'closing' | 'done';
export type LessonStatus = LessonPhase | 'terminal' | 'terminal_preparing';

/** 這堂課用哪個來源、哪個模型；只記是哪一個，不記 key。 */
export interface LessonTeacher { sourceId: string; model: string; effort: string }
/** 換老師時選的；沒給的照那個來源在老師設定裡的值。 */
export interface TeacherChoice { sourceId: string; model?: string; effort?: string }

/** 一份教材的資訊；內容另外存在教材資料夾。kind 是 images 的也可能同時有文字（部分頁面掃描的 PDF）。 */
export interface Material { id: string; kind: 'text' | 'images' | 'url'; name: string; url?: string; chars: number; images: number; at: string }

/** 附上一份教材：檔案的內容（base64）或網址，沒有電腦上的路徑。給 lessonId 是上課中匯入，text 是一起說的話，forTurn 同發問。 */
export type NewMaterial = ({ kind: 'file'; name: string; data: string } | { kind: 'url'; url: string }) & { lessonId?: string; text?: string; forTurn?: number };

/** 課程列表裡的一堂課。 */
export interface LessonSummary {
  id: string; title: string; mode: string; tutor: string; status: LessonStatus; queued: boolean; createdAt: string; updatedAt: string; minutes: number; turns: number;
  /** 停在哪：最後的選項、學習者最後說的話。 */
  last: string; hasReview: boolean; terminalUrl: string | null; deletedAt: string | null;
}
export interface LessonList { lessons: LessonSummary[]; unreadable: number }

/** 一個來源現在為什麼不能用。gone：已經刪掉；none：一個能用的都沒有。 */
export type SourceTrouble = 'gone' | 'not_installed' | 'lock' | 'none';

export type Step = 'check' | 'materials' | 'plan' | 'board' | 'turn' | 'final';

/** 查證標示；sources 是教案列的、真的查過的網址。 */
export interface WebCheck { status: 'none' | 'verified' | 'partial'; sources: string[] }

/** 給網頁看的一堂課。 */
export interface LessonView {
  id: string; title: string; mode: string; tutor: string;
  /** 白板內容、白板上的按鈕與老師用哪種語言；開課後不變。 */
  language: Language;
  status: LessonStatus; queued: boolean;
  /** 排隊時：現在是哪兩堂在寫。 */
  waitingFor: { id: string; title: string }[];
  teacher: (LessonTeacher & { name: string | null; kind: SourceView['kind'] | null; canSearch: boolean; images: boolean | null }) | null;
  /** 這堂課的來源現在為什麼不能用；能用時 null。 */
  teacherProblem: SourceTrouble | null;
  verified: WebCheck['status'] | null; webSources: string[]; seen: number; total: number; turns: number; answered: boolean;
  error: { code: string; detail: string } | null;
  /** startedAt 從開始等的時候算起，包含排隊；checking：這次有「檢查老師」這一步。 */
  progress: { step: Step; startedAt: string; stalled: boolean; checking: boolean } | null;
  closeFailed: boolean; hasReview: boolean; reopened: boolean; takenOver: boolean; hasBlueprint: boolean; terminalUrl: string | null; materials: Material[]; pendingQuestions: number;
  /** 可以繼續，但要老師先寫：終端機那邊問了還沒回答，或回合只寫了前段。送 retry 就會寫。 */
  owesTurn: boolean;
  /** 每回合選了哪個選項，重播時標出來。 */
  chosen: Record<number, number>;
  /** 老師請學習者寫的回合，他寫了什麼。 */
  wrote: Record<number, string>;
}

/** 插圖的狀態；ready 時 file 是圖檔名。 */
export interface AssetEntry { status: 'pending' | 'ready' | 'failed'; file?: string }

/** 推給網頁的一件事。index 是第幾條指令，從 1 開始。 */
export type Update = { type: 'command'; index: number; command: BoardCommand } | { type: 'asset'; key: string; entry: AssetEntry } | { type: 'state'; lesson: LessonView } | { type: 'gone' };

/** 點白板的哪一塊發問；excerpt 是點到的那段字，圖是它的說明。 */
export interface Target { board: string; id: string; excerpt: string }

/** 學習者在白板頁做的事。 */
export type LearnerEvent =
  | { kind: 'answer'; turn: number; optionIndex?: number; dontKnow?: boolean; clientId?: string }
  | { kind: 'ask'; type: 'chat' | 'quick' | 'item' | 'interactive'; text: string; target?: Target; values?: object; state?: string; /** 從請學習者寫的框送出時，回答的是哪一回合。 */ forTurn?: number; clientId?: string }
  | { kind: 'end' | 'retry' | 'wait' | 'reopen' };

/** API 做不到時的回應，每一支都一樣。code 給網頁對固定文字，items 是相關的教材，或不能用的資料夾與程式。 */
export interface ApiProblem { error: { code: string; message: string; items?: { name: string; reason: string; id?: string }[] } }

export type ApiProvider = 'anthropic' | 'openai' | 'google' | 'openrouter' | 'compatible';
export type CheckItemId = 'start' | 'lock' | 'tools' | 'format' | 'vision';
/** 測試的一項。code 是老師沒辦法完成時的原因（login、quota 等），不是這種失敗時 null；detail 是細節或程式最後的訊息。 */
export interface CheckItemView { id: CheckItemId; ok: boolean; code: string | null; detail: string }

/** 一個老師來源；不含 key 與指令參數。 */
export interface SourceView {
  id: string; kind: 'agent' | 'command' | 'api'; name: string; model: string; effort: string; efforts: string[]; maxChars: number | null; usableChars: number;
  available: boolean; reason: string | null; canSearch: boolean; wholeTurn: boolean;
  /** 現在正在測它。 */
  testing: boolean;
  /** 測過沒通過的組合；設定改過的不算。 */
  failed: FailedCheck[];
  /** 測過通過的組合；設定改過的不算。 */
  passed: { model: string; effort: string }[];
  /** 測過而且設定沒變時才有。 */
  check: { at: string; ok: boolean; images: boolean; items: CheckItemView[]; firstCommandSeconds: number | null } | null;
  command?: { program: string; hasArgs: boolean; folders: string[] };
  api?: { provider: ApiProvider; baseUrl: string; hasKey: boolean };
}
export interface TeacherList { sources: SourceView[]; defaultId: string | null; lock: { ok: true } | { ok: false; reason: string } }

/** 測過沒通過的模型與強度，照現在的設定；items 是沒通過的那幾項。 */
export interface FailedCheck { model: string; effort: string; items: CheckItemId[] }
/** 一家提供的一個模型；levels 是它的每一種思考強度實際要傳的模型與強度，空字串是不指定。 */
export interface ModelOption { name: string; /** 就是「預設模型」。 */ preset: boolean; levels: { id: string; model: string; effort: string }[] }
/** null 是問不到。 */
export interface ModelList { models: ModelOption[] | null }

/** 一位老師。自訂的多 how、color、mine；line 是示範句。 */
export interface TutorView { id: string; name: string; style: string; line: string; how?: string; color?: string; mine?: true }
/** 自訂老師表單的內容。 */
export interface TutorInput { name: string; how: string; color: string; sample?: string }
/** 全部老師與上次選的。language 是 null：還沒選過語言。內建老師的 name、style、line 一律是中文，英文照編號查 TUTORS_EN。customBroken：自訂老師的清單檔讀不出來，現在只有內建的。 */
export interface Preferences { tutor: string; language: Language | null; tutors: TutorView[]; customBroken: boolean }
