// 複習包會傳給別人：教案「查證來源」裡的本機路徑只留檔名，網址照舊。
import { mapSources } from '../../shared/board/blueprint.ts';
import type { Language } from '../../shared/lesson.ts';
import { splitByUrl } from '../../shared/urls.ts';

/** 最後一個斜線；「第 1/2 頁」的不算。 */
const LAST_SLASH = String.raw`(?:(?<!\d)[\\/]|[\\/](?!\d))`;
/** 資料夾名稱可能有空白，看不出在哪裡結束，所以從開頭一直拿掉到最後一個斜線：多拿掉一點沒關係，不能留下資料夾。 */
const upToLast = (start: string): RegExp => new RegExp(`${start}(?:.*${LAST_SLASH})?`, 'iu');
/** 一看就是電腦上的位置：前面緊接著字也算。 */
const TOP_FOLDERS = 'Users|home|root|private|Volumes|mnt|media|tmp|var|opt|srv';
const COMPUTER = upToLast(String.raw`(?:file:[\\/]|~[\\/]|(?<![A-Za-z])[A-Za-z]:\\|[\\/](?:${TOP_FOLDERS})[\\/])`);
/** 其他斜線開頭的。前面不是字，才不會把「和/或」當成路徑。 */
const ABSOLUTE = upToLast(String.raw`(?<![\p{L}\p{N}])(?:file:|~[^\s\\/]*|\.{1,2}|[A-Za-z]:)?[\\/]`);
/** 相對路徑：最後是有副檔名的檔案，或整段就是一個路徑。 */
const RELATIVE_FILE = /(?:[^\s\\/]+[\\/])+(?=[^\s\\/]+\.[A-Za-z0-9]{1,5}(?![A-Za-z0-9]))/g;
const RELATIVE_ONLY = /^(\s*)[^\s\\/]+[\\/](?:\S*[\\/])?(?=\S+\s*$)/;

const LOCAL_FILE = { 'zh-Hant': '（本機檔案）', en: '(local file)' };

function fileNameOnly(text: string, language: Language): string {
  const short = text.replace(COMPUTER, '').replace(ABSOLUTE, '').replace(RELATIVE_FILE, '').replace(RELATIVE_ONLY, '$1');
  return text.trim() && !short.trim() ? `${/^\s*/.exec(text)?.[0] ?? ''}${LOCAL_FILE[language]}` : short;
}

/** 教案「查證來源」那一段的本機路徑只留檔名，其他段落不動：課程內容本來就可能在講路徑。 */
export const withoutLocalPaths = (plan: string, language: Language): string => mapSources(plan, language, (line) =>
  splitByUrl(line).map((part) => (part.url ? part.text : fileNameOnly(part.text, language))).join(''));
