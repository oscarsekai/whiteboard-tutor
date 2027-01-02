// 資料根目錄，以及記在那裡的偏好設定：上次選的老師與介面語言。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Language } from '../../shared/lesson.ts';
import { DEFAULT_TUTOR, isBuiltInTutor, isLanguage, isOwnTutorId, TUTORS } from '../../shared/rules.ts';
import { savedPreferences, type SavedPreferences } from '../../shared/schemas/preferences.ts';
import { openDataRoot, writeFileAtomic } from '../files/index.ts';
import { LessonError } from './errors.ts';

export function rootDir(): string {
  return process.env.WHITEBOARD_TUTOR_HOME || path.join(os.homedir(), '.whiteboard-tutor');
}

const preferencesFile = (): string => path.join(rootDir(), 'preferences.json');

/** 檔案裡的原樣；還沒選過，或檔案壞了時是空物件。 */
function savedAsIs(): object {
  try {
    return Object(JSON.parse(fs.readFileSync(preferencesFile(), 'utf8')));
  } catch {
    return {};
  }
}
const readPreferences = (): SavedPreferences => savedPreferences.safeParse(savedAsIs()).data ?? {};

/** 上次選的老師編號；自訂的還在不在由 tutors.ts 看。 */
export function preferredTutor(): string {
  const { tutor } = readPreferences();
  return isBuiltInTutor(tutor) || isOwnTutorId(tutor) ? tutor : DEFAULT_TUTOR;
}
/** 選過的介面語言；沒選過是 null，由網頁照瀏覽器的語言決定。 */
export function preferredLanguage(): Language | null {
  const { language } = readPreferences();
  return isLanguage(language) ? language : null;
}
/** 記下選的老師或介面語言，沒給的那一項不變。 */
export function savePreferences(change: { tutor?: string; language?: string }): void {
  openDataRoot(rootDir());
  writeFileAtomic(preferencesFile(), JSON.stringify({ ...savedAsIs(), ...change }) + '\n');
}

/** 終端機那邊只收內建的：在那裡上課的 agent 讀不到自訂老師的清單。 */
export function assertBuiltInTutor(tutor: unknown): asserts tutor is string {
  if (isBuiltInTutor(tutor)) return;
  throw new LessonError(`老師只能是 ${TUTORS.map((t) => t.id).join('、')}，收到 ${JSON.stringify(tutor)}`, { status: 400 });
}

/** 終端機那邊由誰講：自訂的、不存在的編號都由內建的講，課程的紀錄不改。 */
export const builtInTutor = (tutor: string | undefined): string => (isBuiltInTutor(tutor) ? tutor : DEFAULT_TUTOR);
