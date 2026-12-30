// home.json：從網頁上課的狀態。老課沒有這個檔，第一次從網頁動它時才建立。
import path from 'node:path';
import { z } from 'zod';
import { readSaved } from '../files/index.ts';
import type { WebCheck } from '../../shared/lesson.ts';
import { FILES, writeFileAtomic } from './store.mjs';

const materialSchema = z.object({
  id: z.string(), kind: z.enum(['text', 'images', 'url']), name: z.string(), url: z.string().optional(),
  chars: z.number(), images: z.number(), at: z.string(),
});

const homeSchema = z.object({
  phase: z.enum(['preparing', 'not_ready', 'writing', 'ready', 'interrupted', 'closing', 'done']),
  /** 還在排隊、還沒開始寫。 */
  queued: z.boolean(),
  teacher: z.object({ sourceId: z.string(), model: z.string(), effort: z.string() }).nullable(),
  materials: z.array(materialSchema),
  /** 學習者已經看到第幾條（commands.jsonl 的行數），只會往後。 */
  seen: z.number().int(),
  /** 正在寫或寫到一半的回合；upTo 是這回合要回應到第幾個事件。 */
  turn: z.object({ index: z.number().int(), kind: z.enum(['turn', 'final']), from: z.number().int(), upTo: z.number().int() }).nullable(),
  /** 老師停著或在排隊時，已經有幾條指令，之後多出來的是終端機寫的；老師正在寫時 null。 */
  idleAt: z.number().int().nullable().default(null),
  /** 已經回應過的事件。 */
  handledSeq: z.number().int(),
  error: z.object({ code: z.string(), detail: z.string() }).nullable(),
  /** 查證標示，教案寫好時才有；null 代表沒有這筆紀錄（教案是在終端機寫的），不顯示。 */
  verified: z.enum(['none', 'verified', 'partial']).nullable(),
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
export type HomeRecord = z.infer<typeof homeSchema>;

export const newHome = (over: Partial<HomeRecord>): HomeRecord => ({
  phase: 'ready', queued: false, teacher: null, materials: [], seen: 0, turn: null, idleAt: null, handledSeq: 0, error: null, verified: null, webSources: [],
  closeFailed: false, hasReview: false, reopened: false, takenOver: false, newUrls: [], materialSeq: 0, unconfirmed: [], writerPid: null, ...over,
});

/** 沒有這個檔時 null；內容不對時丟錯（那堂課算讀不出來）。 */
export function readHome(dir: string): HomeRecord | null {
  return readSaved(path.join(dir, FILES.home), (text) => homeSchema.parse(JSON.parse(text)));
}

/** 一堂課的查證標示；跟上到哪裡無關，不必補上終端機那邊的進度。 */
export function readWebCheck(dir: string): WebCheck | null {
  const home = readHome(dir);
  return home?.verified ? { status: home.verified, sources: home.webSources } : null;
}

export const writeHome = (dir: string, home: HomeRecord): void => writeFileAtomic(path.join(dir, FILES.home), `${JSON.stringify(home, null, 2)}\n`);
