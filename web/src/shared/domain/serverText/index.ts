// server 寫的說明只有中文。英文介面照這張表換成英文；表裡沒有的中文不顯示，畫面上照代碼寫的固定文字已經說了大意。
import type { Language } from '@shared/lesson.ts';
import { CHECK_NAMES, PLACE_PROBLEMS } from '@shared/teacher-options.ts';
import { en } from '@/shared/text/en/index.ts';

const HAN = /\p{Script=Han}/u;

// 後面接學習者的檔名或資料夾的句子；下面兩處共用
const NO_PROGRAM = '找不到程式「';
const OPEN_FOLDER = '開放的資料夾 ';
const MOVED = ' 換了位置，請在老師設定重新填';

/** 每一句的中文與英文；後面三項是老師設定裡 server 取的名字。test/web/english/text.test.mjs 會對過原始碼裡還是同一句。錯誤：無，沒列進來的由 serverText 拿掉。副作用：無。 */
export const SERVER_TEXTS: [string, string][] = [
  ['這台電腦沒有安裝', 'It isn’t installed on this computer'],
  ['這個系統沒有支援的檔案鎖，只能用模型 API', 'This system has no supported file lock, so only model APIs work'],
  ['找不到檔案鎖工具 bwrap，請先安裝 bubblewrap 套件', 'The file lock tool bwrap is missing. Install the bubblewrap package first'],
  ['找不到系統的檔案鎖工具 sandbox-exec', 'The system’s file lock tool sandbox-exec is missing'],
  [
    '：系統不允許 bwrap 建立隔離環境（例如 AppArmor 限制了 user namespace）',
    ': the system doesn’t let bwrap create an isolated environment (for example, AppArmor restricts user namespaces)',
  ],
  ['檔案鎖工具在這台電腦上不能用', 'The file lock tool doesn’t work on this computer'],
  ['還沒有可以用的 AI', 'No AI is ready yet'],
  ['這個來源已經不在了', 'This source is gone'],
  ['試講停掉了', 'The sample was stopped'],
  ['它沒有回答', 'It didn’t answer'],
  ['等了太久，沒有完成', 'It took too long and didn’t finish'],
  ['它讀得到檔案，讀檔工具沒有關掉', 'It can read files, so its file tools aren’t off'],
  ['拿不到它的事件紀錄，沒辦法確認工具有沒有關掉', 'Its event log is missing, so we can’t tell if its tools are off'],
  ['它沒有回答，沒辦法確認工具有沒有關掉', 'It didn’t answer, so we can’t tell if its tools are off'],
  ['這個來源沒辦法收圖片', 'This source doesn’t take pictures'],
  ['看不懂測試圖片', 'It couldn’t read the test picture'],
  ['檢查程式跑不起來', 'The check itself won’t run'],
  ['讀得到沒開放的檔案', 'It can read files that aren’t open to it'],
  ['連得到這台電腦的網路服務', 'It can reach network services on this computer'],
  ['寫得進沒開放的位置', 'It can write to places that aren’t open to it'],
  ['這台電腦上找不到這個程式', 'Can’t find this program on this computer'],
  ['它用了不該開的工具：', 'It used tools that should be off: '],
  [NO_PROGRAM, 'Can’t find the program “'],
  [OPEN_FOLDER, 'Open folder '],
  [MOVED, ' has moved. Enter it again in teacher settings'],
  [' 裝的位置', '’s location: '],
  ['沒通過「', 'Didn’t pass “'],
  ['自己填的指令', 'My command'],
  ['模型 API', 'Model API'],
  ['預設模型', 'Default model'],
];

const pairs = <K extends string>(from: Record<K, string>, to: Record<NoInfer<K>, string>): [string, string][] =>
  Object.entries<string>(from).map(([key, text]) => [text, Object.entries<string>(to).find(([k]) => k === key)?.[1] ?? text]);
/** 最長的先換：短的可能是長的一部分。標點最後才換。 */
const LONGEST_FIRST = [
  ...SERVER_TEXTS,
  ...pairs(CHECK_NAMES, en.teachers.checks),
  ...pairs(PLACE_PROBLEMS, en.teachers.places),
  ['：', ': '],
  ['」', '”'],
].toSorted((a, b) => b[0].length - a[0].length);

const inEnglish = (text: string): string => LONGEST_FIRST.reduce((t, [from, to]) => t.replaceAll(from, to), text);

const anyOf = (texts: Record<string, string>): string => `(?:${Object.values(texts).join('|')})`;
const FAILED_CHECK = `(?:沒通過「${anyOf(CHECK_NAMES)}」：)?`;
/** 夾著學習者的檔名或資料夾的說明：中間那一段照原樣，前後才換成英文。 */
const WITH_NAME = [
  `(${FAILED_CHECK}${NO_PROGRAM})(.+)(」)`,
  `(${FAILED_CHECK}${OPEN_FOLDER})(.+)(${MOVED}|：${anyOf(PLACE_PROBLEMS)})`,
  `(${FAILED_CHECK})(/.+)(：${anyOf(PLACE_PROBLEMS)})`,
  // 程式啟動不了時系統給的訊息
  `(${FAILED_CHECK})(Error: spawn .+ E[A-Z0-9]+)()`,
].map((pattern) => new RegExp(`^${pattern}$`));

/** 一行說明的英文；沒有對應說法的部分拿掉。 */
function lineInEnglish(line: string): string {
  for (const pattern of WITH_NAME) {
    const found = pattern.exec(line);
    if (found) return `${inEnglish(found[1])}${found[2]}${inEnglish(found[3])}`;
  }
  return line.split('、').map(inEnglish).filter((part) => !HAN.test(part)).join('\n');
}

/** server 寫的一段說明用介面的語言顯示；英文介面沒有對應說法的部分拿掉，可能整段是空字串。學習者的檔名與資料夾照原樣。整段都不是 server 寫的（檔名清單、教案的問題）不要交給它。錯誤：無。副作用：無。 */
export function serverText(text: string, language: Language): string {
  if (language !== 'en' || !HAN.test(text)) return text;
  return text.split('\n').map(lineInEnglish).filter(Boolean).join('\n');
}

/** 名字：學習者自己取的照原樣，只換 server 取的那幾個。錯誤：無。副作用：無。 */
export const serverName = (name: string, language: Language): string =>
  language === 'en' ? (SERVER_TEXTS.find(([from]) => from === name)?.[1] ?? name) : name;
