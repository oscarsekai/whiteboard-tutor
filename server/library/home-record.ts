// home.json：從網頁上課的狀態。老課沒有這個檔，第一次從網頁動它時才建立。
import path from 'node:path';
import type { WebCheck } from '../../shared/lesson.ts';
import { homeRecord, type HomeRecord } from '../../shared/schemas/home-record.ts';
import { readSaved, writeFileAtomic } from '../files/index.ts';
import { FILES } from './names.ts';

export type { HomeRecord } from '../../shared/schemas/home-record.ts';

export const newHome = (over: Partial<HomeRecord>): HomeRecord => ({
  phase: 'ready', queued: false, teacher: null, materials: [], seen: 0, turn: null, idleAt: null, handledSeq: 0, error: null,
  verified: null, webSources: [], closeFailed: false, hasReview: false, reopened: false, takenOver: false, newUrls: [],
  materialSeq: 0, unconfirmed: [], writerPid: null, ...over,
});

/** 沒有這個檔時 null；內容不對時丟錯（那堂課算讀不出來）。 */
export function readHome(dir: string): HomeRecord | null {
  return readSaved(path.join(dir, FILES.home), (text) => homeRecord.parse(JSON.parse(text)));
}

/** 一堂課的查證標示；跟上到哪裡無關，不必補上終端機那邊的進度。 */
export function readWebCheck(dir: string): WebCheck | null {
  const home = readHome(dir);
  return home?.verified ? { status: home.verified, sources: home.webSources } : null;
}

export const writeHome = (dir: string, home: HomeRecord): void =>
  writeFileAtomic(path.join(dir, FILES.home), `${JSON.stringify(home, null, 2)}\n`);
