// 播放器對外的介面：首頁、終端機白板頁、複習包都照這份用。
import type { BoardCommand, Language, Target, TutorView, WebCheck } from '../shared/lesson.ts';
import type { StatusOptions } from './dock/status.ts';
import type { PictureState } from './figures/figure.ts';

/** forTurn：從請學習者寫的那個框送出時才有，是回答哪一回合。 */
interface Answer { forTurn?: number }

export interface PlayerConfig {
  mode: 'live' | 'review';
  /** 放播放器的容器，要跟視窗一樣大；沒給就是整個頁面。 */
  root?: HTMLElement;
  /** 課程的語言，白板上的字與老師名字用它；沒給就是中文。 */
  language?: Language;
  /** 介面的語言，外圍的側欄與提示用它；沒給就跟課程一樣。 */
  frameLanguage?: Language;

  // ---- 外面自己畫的元素 ----
  /** 側欄最上面、側欄按鈕右邊、側欄「這堂課」那一組、底部面板最上面。 */
  home?: HTMLElement; lead?: HTMLElement; tools?: HTMLElement; dockSlot?: HTMLElement;

  // ---- 複習包 ----
  /** 每回合被選的選項、學習者自己寫的內容。 */
  chosen?: Record<number, number>; wrote?: Record<number, string>;
  /** 已知的插圖；上課中由 setAsset 更新。 */
  assets?: Record<string, PictureState>;
  /** 一開始就列在目錄的白板。 */
  boardList?: { board: string; title: string }[];
  /** 點目錄時先問；回傳 true 表示已經處理了。 */
  onTocJump?(board: string): boolean;
  /** 這一頁的 nonce，互動圖要用。 */
  frameNonce?: string;

  // ---- 內容與進度 ----
  /** 教案的文字；還沒寫好是 null，取不到時 reject。 */
  loadBlueprint(): Promise<string | null>;
  /** 查證標示；null 不顯示。 */
  webCheck?: WebCheck | null;
  /** 學習者看到第幾條了（從第一條算起的條數）；還原的也算。 */
  onProgress?(count: number): void;
  /** 全部播完。 */
  onIdle?(last: BoardCommand | null): void;

  // ---- 學習者做了什麼 ----
  onChoice?(cmd: BoardCommand, index: number): void;
  onQuick?(text: string): void;
  onChat?(text: string, answer: Answer): void;
  onItem?(target: Target, text: string): void;
  /** 互動圖的「問老師」；沒送成時用 inputText 放回輸入的字、呼叫 reattach 放回「附上」。 */
  onAsk?(
    question: { text: string; target: Target; values: Record<string, unknown>; state: string } & Answer,
    undo: { inputText: string; reattach(): void },
  ): void;
  /** 兩個都沒給就不放匯入教材的「＋」；格式、大小、網址已經擋過。 */
  onMaterialFile?(file: File, text: string, answer: Answer): void;
  onMaterialUrl?(url: string, text: string, answer: Answer): void;
  onEnd?(): void;

  // ---- 老師 ----
  onTutor?(id: string): void;
  /** 一開始的老師清單；沒給就是內建的。 */
  tutors?: TutorView[];
  /** 給了才能在老師選單新增、修改自訂老師；null 是新增。 */
  onEditTutor?(id: string | null): void;
}

export interface Player {
  // ---- 播放 ----
  /** 排到最後面，沒在播就開始播。 */
  enqueue(cmds: BoardCommand[]): void;
  /** 第一次載入：全部直接畫好，不播動畫。 */
  restore(cmds: BoardCommand[]): void;
  /** 沒播完的全部直接畫好。 */
  flush(): void;
  /** 快轉到還沒播到的那塊白板；已經播到或沒有那塊時回傳 false。 */
  fastForwardTo(board: string): boolean;
  isBusy(): boolean;

  // ---- 底部面板 ----
  showChoices(cmd: BoardCommand): void;
  hideChoices(): void;
  choicesShown(): BoardCommand | null;
  setTranscript(text: string): void;
  setStatus(text: string, options?: StatusOptions): void;
  flashStatus(text: string, ms: number): void;
  setConnLost(lost: boolean): void;
  /** 沒送成，把字放回輸入框。 */
  restoreInput(text: string): void;
  /** 「已交給老師：…」；空字串收起。 */
  setMaterialNote(name: string): void;
  /** 收掉附上的互動圖。 */
  stopAsking(): void;

  // ---- 課程 ----
  /** 下課，或下課沒送成功而恢復上課。 */
  setEnded(ended: boolean): void;
  setAsset(key: string, state: PictureState): void;
  /** 清單裡沒有的編號顯示成內建的第一位。 */
  setTutor(id: string): void;
  /** trouble：自訂老師現在不能用的原因，寫在選單裡，也不能新增；空字串是沒事。 */
  setTutors(list: TutorView[], trouble?: string): void;
  tutor(): string;
  /** null 是沒有這筆紀錄，不顯示。 */
  setWebCheck(mark: WebCheck | null): void;
  /** 拿掉整個播放器：停掉播放、計時與監聽，之後不再呼叫任何 config 的函式。 */
  destroy(): void;
}
