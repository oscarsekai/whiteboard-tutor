// 匯入的教材：白板頁上傳的檔案存進課程資料夾，貼的網址原樣記下；
// 各寫一筆 type: "material" 的學習者訊息，叫醒 wait。server 不去抓網址，由老師自己讀。
import { hasEnded } from '../../shared/board/history.ts';
import { fileExt, MATERIAL_TYPES, materialFileProblem, materialUrlProblem, nonEmpty } from '../../shared/rules.ts';
import type { LessonEvent } from '../../shared/schemas/records.ts';
import { answerTo } from '../classroom/messages.ts';
import { LessonError } from '../library/errors.ts';
import { readCommands, readEvents } from '../library/store.ts';
import { saveOriginal } from '../library/terminal-materials.ts';
import { terminalWrite } from '../library/writes.ts';

/** 跟教材一起交的話；可能就是老師請他寫的內容，forTurn 是回答哪一回合。 */
interface Message { text: string; forTurn?: number; clientId?: string }
type ImportedMaterial = { kind: 'file'; path: string; name: string; mimeType: string; size: number } | { kind: 'url'; url: string };

/** 寫入一筆 material 事件；順序跟 POST /event 一樣：鎖 → 已下課（409）→ 格式（400，problem 不是 null 時）。 */
function appendMaterial<M extends ImportedMaterial>(
  dir: string, problem: string | null, { text, forTurn, clientId }: Message, store: () => M,
): Promise<LessonEvent & { material: M }> {
  return terminalWrite(dir, (w) => {
    const events = readEvents(dir);
    if (hasEnded(events)) throw new LessonError('已經下課', { status: 409 });
    if (problem) throw new LessonError(problem, { status: 400 });
    const material = store();
    const answer = nonEmpty(text) ? answerTo(forTurn, readCommands(dir), events) : {};
    const from = clientId === undefined ? {} : { clientId };
    return w.event({ name: 'learner_said', type: 'material', text, ...answer, ...from, material });
  });
}

/** 上傳檔案：存進課程資料夾。 */
export const addMaterialFile = (dir: string, { name, data, ...message }: Message & { name: string; data: Uint8Array }) =>
  appendMaterial(dir, materialFileProblem(name, data.length), message, () =>
    ({ kind: 'file' as const, path: saveOriginal(dir, name, data), name, mimeType: MATERIAL_TYPES[fileExt(name)], size: data.length }));

/** 貼網址：只記下網址，不去抓。 */
export const addMaterialUrl = (dir: string, { url, ...message }: Message & { url: unknown }) =>
  appendMaterial(dir, materialUrlProblem(url), message, () => ({ kind: 'url' as const, url: String(url).trim() }));
