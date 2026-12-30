// 哪些位置不能開放給老師程式，存檔時與每次執行前都檢查。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isErrno } from '../files/index.ts';
import { PLACE_PROBLEMS, type PlaceProblem } from '../../shared/teacher-options.ts';
import { inside, MAC_DATA, realPlace } from './place.ts';

const placeOf = (p: string): string => {
  try {
    return realPlace(p);
  } catch (e) {
    if (isErrno(e, 'ENOENT')) return path.resolve(p); // 還沒建立，例如沒有存過 key
    throw e;
  }
};

/** 存 API key 的使用者設定資料夾。 */
export const configDir = (): string => path.join(os.homedir(), '.config', 'whiteboard-tutor');
/** 課程與 key：裡面的東西一律不能開放。 */
const privatePlaces = (root: string): string[] => [root, configDir()].map(placeOf);

/** place 是不是 x、或包含 x。macOS 的 /System 也包含使用者的檔案，所以兩種寫法都比。 */
const contains = (place: string, x: string): boolean => inside(x, place) || (process.platform === 'darwin' && inside(MAC_DATA + x, place));

/** 不能是、不能包含、也不能位在課程資料根目錄與設定資料夾裡。家目錄與它的上層（含根目錄）也不行。 */
function forbidden(p: string, root: string): 'home' | 'private' | null {
  const place = placeOf(p);
  if (contains(place, placeOf(os.homedir()))) return 'home';
  if (privatePlaces(root).some((x) => inside(place, x) || contains(place, x))) return 'private';
  return null;
}

/** 本專案自己的資料夾：開放出去，那支程式就能改掉下次在鎖外執行的程式。只管開放的資料夾，執行檔與內建老師放在裡面沒關係，那些只開放讀取。 */
const PROJECT = path.resolve(import.meta.dirname, '..', '..');

/** 學習者填的資料夾能不能開放；可以時回傳真正的位置，之後只認那個位置。 */
export function openableFolder(folder: string, root: string): { place: string } | { problem: PlaceProblem } {
  if (!path.isAbsolute(folder)) return { problem: 'not_absolute' };
  let place: string;
  try {
    place = realPlace(folder);
    if (!fs.statSync(place).isDirectory()) return { problem: 'not_folder' };
  } catch {
    return { problem: 'missing' };
  }
  const project = placeOf(PROJECT);
  const problem = forbidden(place, root) ?? (inside(place, project) || contains(place, project) ? 'project' : null);
  return problem ? { problem } : { place };
}

/** 執行檔本身也會變成讀得到的檔案，不能指到課程或 key。 */
export const commandProblem = (file: string, root: string): PlaceProblem | null =>
  (privatePlaces(root).some((p) => inside(placeOf(file), p)) ? 'program_private' : null);

/** 存檔時記下的真正位置。place 是程式的，找不到程式時 null。 */
export interface SavedPlaces { place: string | null; folders: string[] }

/**
 * 程式還在不在存檔時的位置。沒開放資料夾時不管：老師改不到任何東西，換了位置是學習者自己更新程式。
 * 有開放時，老師能把裡面的程式或上層資料夾換成連結，跟著連過去就會開放別的檔案。
 */
export const programMoved = (file: string, saved: SavedPlaces): PlaceProblem | null =>
  (saved.folders.length && placeOf(file) !== saved.place ? 'program_moved' : null);

/** 每次執行前再確認一次：存檔之後，資料夾與程式可能被換掉。 */
export function changedSinceSaved(file: string, saved: SavedPlaces, root: string): string | null {
  for (const folder of saved.folders) {
    const now = openableFolder(folder, root);
    if ('problem' in now) return `開放的資料夾 ${folder}：${PLACE_PROBLEMS[now.problem]}`;
    if (now.place !== folder) return `開放的資料夾 ${folder} 換了位置，請在老師設定重新填`;
  }
  const problem = programMoved(file, saved) ?? commandProblem(file, root);
  return problem && `${file}：${PLACE_PROBLEMS[problem]}`;
}

/** 內建程式的安裝位置也不能是、不能包含禁止開放的地方。 */
export function installProblem(places: string[], root: string): string | null {
  const problem = places.map((p) => forbidden(p, root)).find((p) => p !== null);
  return problem ? PLACE_PROBLEMS[problem] : null;
}
