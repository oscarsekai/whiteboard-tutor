// 播放器（player/core.js）給前端用的部分；說明寫在 createPlayer 的註解。
declare module 'whiteboard-player' {
  import type { BoardCommand, Language, Target, TutorView, WebCheck } from '@shared/lesson.ts';

  export interface PlayerConfig {
    mode: 'live' | 'review';
    root: HTMLElement;
    /** 課程的語言，白板上的字與老師名字用它。 */
    language: Language;
    /** 介面的語言，外圍的側欄與提示用它。 */
    frameLanguage: Language;
    /** 放在側欄最上面。 */
    home?: HTMLElement;
    lead?: HTMLElement;
    tools?: HTMLElement;
    dockSlot?: HTMLElement;
    /** 下面四個給 review：每回合選了哪個選項、自己寫了什麼、插圖、一開始就列在目錄的白板。 */
    chosen?: Record<number, number>;
    wrote?: Record<number, string>;
    assets?: Record<string, { status: string; src: string | null }>;
    boardList?: { board: string; title: string }[];
    onTocJump?(board: string): boolean;
    webCheck?: WebCheck | null;
    loadBlueprint(): Promise<string | null>;
    onProgress?(count: number): void;
    onIdle?(last: BoardCommand | null): void;
    onChoice?(cmd: BoardCommand, index: number): void;
    onQuick?(text: string): void;
    /** forTurn：從請學習者寫的框送出時，回答的是哪一回合。 */
    onChat?(text: string, answer: { forTurn?: number }): void;
    onItem?(target: Target, text: string): void;
    onAsk?(question: { text: string; target: Target; values: Record<string, unknown>; state: string; forTurn?: number }, undo: { inputText: string; reattach(): void }): void;
    /** 給了才有匯入教材的「＋」；格式與大小已經擋過。 */
    onMaterialFile?(file: File, text: string, answer: { forTurn?: number }): void;
    onMaterialUrl?(url: string, text: string, answer: { forTurn?: number }): void;
    onTutor?(id: string): void;
    /** 一開始的老師清單；沒給就是內建的。 */
    tutors?: TutorView[];
    /** 給了才能在老師選單新增、修改自訂老師；null 是新增。 */
    onEditTutor?(id: string | null): void;
    onEnd?(): void;
  }
  export interface Player {
    enqueue(cmds: BoardCommand[]): void;
    restore(cmds: BoardCommand[]): void;
    flush(): void;
    fastForwardTo(board: string): boolean;
    showChoices(cmd: BoardCommand): void;
    hideChoices(): void;
    choicesShown(): BoardCommand | null;
    setTranscript(text: string): void;
    setStatus(text: string, options?: { waiting?: boolean; busy?: boolean; said?: string; seconds?: number }): void;
    flashStatus(text: string, ms: number): void;
    setConnLost(lost: boolean): void;
    setEnded(ended: boolean): void;
    setAsset(key: string, entry: { status: string; src: string | null }): void;
    /** 清單裡沒有的編號顯示成內建的第一位。 */
    setTutor(id: string): void;
    /** trouble：自訂老師現在不能用的原因，寫在選單裡，也不能新增；空字串是沒事。 */
    setTutors(list: TutorView[], trouble?: string): void;
    /** null 是沒有這筆紀錄，不顯示。 */
    setWebCheck(mark: WebCheck | null): void;
    tutor(): string;
    restoreInput(text: string): void;
    stopAsking(): void;
    isBusy(): boolean;
    destroy(): void;
  }
  export function createPlayer(config: PlayerConfig): Player;
}
