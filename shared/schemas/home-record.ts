// home.json：從網頁上課的狀態。
import { z } from 'zod';
import { material } from './materials.ts';

/** 這堂課用哪個來源、哪個模型；只記是哪一個，不記 key。 */
const lessonTeacher = z.object({ sourceId: z.string(), model: z.string(), effort: z.string() });
/** 一堂課用的老師，型別從上面的格式產生。 */
export type LessonTeacher = z.infer<typeof lessonTeacher>;

const lessonPhase = z.enum(['preparing', 'not_ready', 'writing', 'ready', 'interrupted', 'closing', 'done']);
/** 網頁上課的狀態，型別從上面的格式產生。 */
export type LessonPhase = z.infer<typeof lessonPhase>;
const webCheckStatus = z.enum(['none', 'verified', 'partial']);
/** 查證標示；sources 是教案列的、真的查過的網址。 */
export interface WebCheck { status: z.infer<typeof webCheckStatus>; sources: string[] }

/** 整個檔。沒有的欄位只有寫了預設值的可以缺。 */
export const homeRecord = z.object({
  phase: lessonPhase,
  /** 還在排隊、還沒開始寫。 */
  queued: z.boolean(),
  teacher: lessonTeacher.nullable(),
  materials: z.array(material),
  /** 學習者已經看到第幾條指令，只會往後。 */
  seen: z.number().int(),
  /** 正在寫或寫到一半的回合；upTo 是這回合要回應到第幾個事件。 */
  turn: z.object({
    index: z.number().int(), kind: z.enum(['turn', 'final']), from: z.number().int(), upTo: z.number().int(),
  }).nullable(),
  /** 老師停著或在排隊時，已經有幾條指令，之後多出來的是終端機寫的；老師正在寫時 null。 */
  idleAt: z.number().int().nullable().default(null),
  /** 已經回應過的事件。 */
  handledSeq: z.number().int(),
  error: z.object({ code: z.string(), detail: z.string() }).nullable(),
  /** 查證標示，教案寫好時才有；null 代表沒有這筆紀錄（教案是在終端機寫的），不顯示。 */
  verified: webCheckStatus.nullable(),
  /** 教案列的、真的出現在上網紀錄裡的網址。 */
  webSources: z.array(z.string()),
  closeFailed: z.boolean(),
  hasReview: z.boolean(),
  /** 上完後按了「再繼續上」，還沒送出問題。 */
  reopened: z.boolean(),
  takenOver: z.boolean(),
  /** 上課中匯入、還沒補進教案的網址。 */
  newUrls: z.array(z.string()),
  /** 終端機那邊匯入的教材，收到第幾個事件了。 */
  materialSeq: z.number().int().default(0),
  /** 從終端機收下、還沒問過學習者「老師讀不到也要繼續嗎」的教材。 */
  unconfirmed: z.array(z.string()).default([]),
  writerPid: z.number().int().nullable(),
});
/** 整個檔的內容，型別從上面的格式產生。 */
export type HomeRecord = z.infer<typeof homeRecord>;

/** 終端機寫入前只看這幾項：其他欄位壞掉不影響那邊上課。接手的標記看真假值：不是布林時寧可擋下，不能兩邊一起寫。 */
export const terminalGuard = z.looseObject({
  takenOver: z.unknown().optional().transform(Boolean),
  phase: lessonPhase.nullable().catch(null), writerPid: z.number().nullable().catch(null),
});
