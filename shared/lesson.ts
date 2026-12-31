// 首頁 server 與網頁共用的課程資料形狀。只有型別。

/** 介面與課程的語言。 */
export type { Language } from './rules.ts';
import type { Language } from './rules.ts';

export type { BoardCommand } from './schemas/records.ts';
export type { LessonTeacher, WebCheck } from './schemas/home-record.ts';
export type { Material } from './schemas/materials.ts';
export type { LearnerEvent, NewMaterial, Target, TeacherChoice } from './schemas/home-requests.ts';
export type { ApiProvider } from './providers.ts';
export type { CheckItem as CheckItemView, CheckItemId } from './schemas/teacher-sources.ts';
export type { TutorInput } from './schemas/tutors.ts';
import type { LessonPhase, LessonTeacher, WebCheck } from './schemas/home-record.ts';
import type { Material } from './schemas/materials.ts';
import type { SavedPicture } from './schemas/pictures.ts';
import type { BoardCommand } from './schemas/records.ts';
import type { ApiProvider } from './providers.ts';
import type { CheckItem as CheckItemView, CheckItemId } from './schemas/teacher-sources.ts';

/** 一堂課現在的狀態：網頁這邊的，加上在終端機的兩種。 */
export type LessonStatus = LessonPhase | 'terminal' | 'terminal_preparing';

/** 課程列表裡的一堂課。 */
export interface LessonSummary {
  id: string; title: string; mode: string; tutor: string; status: LessonStatus; queued: boolean;
  createdAt: string; updatedAt: string; minutes: number; turns: number;
  /** 停在哪：最後的選項、學習者最後說的話。 */
  last: string; hasReview: boolean; terminalUrl: string | null; deletedAt: string | null;
}
/** 課程列表；unreadable 是有幾堂讀不出來。 */
export interface LessonList { lessons: LessonSummary[]; unreadable: number }

/** 一個來源現在為什麼不能用。gone：已經刪掉；none：一個能用的都沒有。 */
export type SourceTrouble = 'gone' | 'not_installed' | 'lock' | 'none';

/** 老師正在做哪一步。 */
export type Step = 'check' | 'materials' | 'plan' | 'board' | 'turn' | 'final';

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
  closeFailed: boolean; hasReview: boolean; reopened: boolean; takenOver: boolean;
  hasBlueprint: boolean; terminalUrl: string | null; materials: Material[]; pendingQuestions: number;
  /** 可以繼續，但要老師先寫：終端機那邊問了還沒回答，或回合只寫了前段。送 retry 就會寫。 */
  owesTurn: boolean;
  /** 每回合選了哪個選項，重播時標出來。 */
  chosen: Record<number, number>;
  /** 老師請學習者寫的回合，他寫了什麼。 */
  wrote: Record<number, string>;
}

/** 插圖的狀態；ready 時 file 是圖檔名。 */
export type AssetEntry = Pick<SavedPicture, 'status' | 'file'>;

/** 推給網頁的一件事。index 是第幾條指令，從 1 開始。 */
export type Update =
  | { type: 'command'; index: number; command: BoardCommand }
  | { type: 'asset'; key: string; entry: AssetEntry }
  | { type: 'state'; lesson: LessonView }
  | { type: 'gone' };

/** API 做不到時的回應，每一支都一樣。code 給網頁對固定文字，items 是相關的教材，或不能用的資料夾與程式。 */
export interface ApiProblem { error: { code: string; message: string; items?: { name: string; reason: string; id?: string }[] } }

/** 一個老師來源；不含 key 與指令參數。 */
export interface SourceView {
  id: string; kind: 'agent' | 'command' | 'api'; name: string; model: string; effort: string;
  efforts: string[]; maxChars: number | null; usableChars: number;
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
/** 全部來源、預設用哪一個，以及這台電腦的檔案鎖能不能用。 */
export interface TeacherList { sources: SourceView[]; defaultId: string | null; lock: { ok: true } | { ok: false; reason: string } }

/** 測過沒通過的模型與強度，照現在的設定；items 是沒通過的那幾項。 */
export interface FailedCheck { model: string; effort: string; items: CheckItemId[] }
/** 一家提供的一個模型；levels 是它的每一種思考強度實際要傳的模型與強度，空字串是不指定。 */
export interface ModelOption { name: string; /** 就是「預設模型」。 */ preset: boolean; levels: { id: string; model: string; effort: string }[] }
/** null 是問不到。 */
export interface ModelList { models: ModelOption[] | null }

/** 一位老師。自訂的多 how、color、mine；line 是示範句。 */
export interface TutorView { id: string; name: string; style: string; line: string; how?: string; color?: string; mine?: true }
/** 全部老師與上次選的。language 是 null：還沒選過語言。內建老師的 name、style、line 一律是中文，英文照編號查 TUTORS_EN。customBroken：自訂老師的清單檔讀不出來，現在只有內建的。 */
export interface Preferences { tutor: string; language: Language | null; tutors: TutorView[]; customBroken: boolean }
