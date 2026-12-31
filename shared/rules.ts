// 課堂工具與播放器共用的小規則。只有常數與純函式：沒有副作用、不丟錯。

/** 介面與課程可以選的語言。 */
export const LANGUAGES = ['zh-Hant', 'en'] as const;
/** 語言的代號。 */
export type Language = (typeof LANGUAGES)[number];
/** 沒寫語言的都是它：舊課、終端機開的課。 */
export const DEFAULT_LANGUAGE: Language = 'zh-Hant';
/** 是不是可以選的語言。 */
export const isLanguage = (v: unknown): v is Language => LANGUAGES.some((l) => l === v);
/** 這堂課用哪種語言上。 */
export const lessonLanguage = (head: { language?: unknown } | null | undefined): Language =>
  (isLanguage(head?.language) ? head.language : DEFAULT_LANGUAGE);

/** 一條白板指令，還不知道合不合格。 */
type Command = { [field: string]: unknown } | null | undefined;

/** 三個快速回應，照課程的語言；白板頁的按鈕文字與 POST /event 的 quick 驗證用同一份。 */
export const QUICK_REPLIES: Record<Language, string[]> = {
  'zh-Hant': ['沒聽懂，換個方式講', '詳細一點', '舉個例子'],
  en: ['I didn’t get it, try another way', 'More detail', 'Give an example'],
};

/** quiz 選項下方的「不知道」，送出時是一筆 quick 事件。 */
export const DONT_KNOW: Record<Language, string> = { 'zh-Hant': '不知道', en: 'I don’t know' };

/** quick 事件可以帶的文字：三個快速回應加上「不知道」。 */
export const quickTexts = (language: Language): string[] => [...QUICK_REPLIES[language], DONT_KNOW[language]];

/** 說要下課的話，和其實還要繼續的（「下課前再考一題」）。 */
const ENDING: Record<Language, { says: RegExp; notYet: RegExp }> = {
  'zh-Hant': {
    says: /下課|結束(這堂|本|今天的)?課|今天就?到這|到這裡就好|(做|給我|看)總結|收尾/u,
    notYet: /再(?!見)|還|不要|先不|繼續|下課前|結束前/u,
  },
  en: {
    says: /\b(end|finish|stop|leave|wrap up)\b.*\b(class|lesson|here|today)\b|\bend class\b|that[’']s all|\bI[’']m done\b/iu,
    notYet: /\b(before|another|more|again|keep|continue|don[’']t|not|then)\b/iu,
  },
};
/** 選方向（ask 的 about 是 next）的這個選項是不是要下課；是的話選了就下課，不再交給老師寫一回合。 */
export const endsClass = (option: string, language: Language): boolean =>
  ENDING[language].says.test(option) && !ENDING[language].notYet.test(option);

/** 請學習者寫，老師沒說要寫什麼時的說明。 */
export const WRITE_DEFAULT: Record<Language, string> = { 'zh-Hant': '寫下你的算式或想法', en: 'Write down your work or your thinking' };

/** 是不是 AI 插圖指令。 */
export const isPicture = (cmd: Command): boolean => cmd?.do === 'show' && cmd.as === 'picture';

/** 插圖的識別：server 存檔、assets.json 與白板頁對圖都用它，同一個 id 每回合重畫是不同張。 */
export const pictureKey = (cmd: { id?: unknown; turn?: unknown }): string => `${cmd.id}-t${cmd.turn}`;

/**
 * 老師的口吻：白板頁左下角隨時換，下一回合生效。只影響講法，事實、數字、考題不變。
 * line 是選單裡的示範句；每一種怎麼講寫在 references/tutors.md。
 */
export const TUTORS: { id: string; name: string; style: string; line: string }[] = [
  { id: 'steady', name: '文老師', style: '沉穩嚴謹', line: '先把問題看清楚，再一步一步推。' },
  { id: 'gossip', name: '小道', style: '愛講八卦', line: '這件事我去打聽過了，跟大家想的不一樣。' },
  { id: 'detective', name: '偵探', style: '找線索', line: '線索有兩條，都指向同一個地方。' },
  { id: 'chef', name: '廚師', style: '講備料和火候', line: '先把料備好，等等上菜才快。' },
  { id: 'fixer', name: '修理師傅', style: '拆開來看', line: '拆開來看，其實只有兩個零件。' },
];
/** 內建老師的英文名字與介紹；API 一律回中文那份，要顯示英文的地方照編號來查。 */
export const TUTORS_EN: Record<string, { name: string; style: string; line: string }> = {
  steady: {
    name: 'Professor Wen', style: 'Calm and precise', line: 'Let’s look at the problem first, then work through it step by step.',
  },
  gossip: { name: 'Scoop', style: 'Loves the inside story', line: 'I asked around, and it’s not what everyone thinks.' },
  detective: { name: 'Detective', style: 'Follows the clues', line: 'We have two clues, and they point to the same place.' },
  chef: { name: 'Chef', style: 'All about prep and timing', line: 'Prep first, and serving is quick.' },
  fixer: { name: 'Fixer', style: 'Takes things apart', line: 'Take it apart, and there are only two pieces.' },
};
/** 這位老師用這個語言顯示的樣子；自訂的只換「自訂」兩個字，學習者寫的不翻譯。 */
export const tutorIn = <T extends { id: string; mine?: boolean }>(tutor: T, language: Language): T =>
  (language === 'en' ? { ...tutor, ...(tutor.mine ? { style: 'Your own' } : TUTORS_EN[tutor.id]) } : tutor);
/** 沒選過老師時由誰講。 */
export const DEFAULT_TUTOR = 'steady';
/** 是不是內建的老師；自訂的另外存在課程庫。 */
export const isBuiltInTutor = (id: unknown): id is string => TUTORS.some((t) => t.id === id);

/** 自訂老師的編號以它開頭，跟內建的不會撞在一起。 */
const OWN_TUTOR = 'my-';
/** 是不是自訂老師的編號；還在不在由課程庫看。 */
export const isOwnTutorId = (id: unknown): id is string =>
  typeof id === 'string' && id.startsWith(OWN_TUTOR) && id.length > OWN_TUTOR.length;

/** 自訂老師的頭像顏色；顏色叫什麼寫在網頁的文字檔。 */
export const TUTOR_COLORS = [
  { color: '#f3c9c0' }, { color: '#f6dc9a' }, { color: '#cfe3b4' }, { color: '#bfe0e6' }, { color: '#cbd3f0' }, { color: '#e2cdea' },
];
/** 自訂老師的上限：名字算寬度，怎麼講話、示範句各幾個字，一共幾位。 */
export const TUTOR_LIMITS = { name: 24, how: 300, sample: 400, count: 20 };

/** 長度：一個字算一個，表情符號也是；頭尾空白不算。 */
export const textLength = (s: unknown): number => Array.from(String(s).trim()).length;

/** 寬度：半形的英文、數字、符號與歐文字母算 1，其他（中日韓文字、全形符號、表情符號）算 2；頭尾空白不算。 */
export const textWidth = (s: unknown): number => Array.from(String(s).trim())
  .reduce((sum, ch) => sum + (/^[\u0020-\u024f\u2010-\u201f\uff61-\uffdc]$/u.test(ch) ? 1 : 2), 0);

/** `ask` 的 about：next 選方向、quiz 考題、write 請學習者自己寫（選項是寫不出來時的退路）。 */
export const ASK_KINDS = ['next', 'quiz', 'write'];

/** 這條是不是請學習者自己寫的結尾。 */
export const asksToWrite = (cmd: Command): boolean => cmd?.do === 'ask' && cmd.about === 'write';

/** 這條是不是題目：自成一段，排在這回合的板書和圖下面。 */
export const isQuestionNote = (cmd: Command): boolean => cmd?.do === 'note' && cmd.place === 'question';

/** 這筆事件是不是學習者照老師的要求寫的內容；forTurn 是回答哪一回合。 */
export const isWrittenAnswer = (e: { [field: string]: unknown }): boolean =>
  e.name === 'learner_said' && e.type !== 'choice' && e.forTurn !== undefined;

/** 學習者一則訊息最多幾個字元。 */
export const MESSAGE_MAX = 10_000;

/** 結構圖 SVG 不可以有的元素（小寫比對）。驗證用 regex、播放器用 DOM，清單只有這一份。 */
export const SVG_FORBIDDEN = ['script', 'style', 'foreignobject', 'image', 'a', 'animate', 'set', 'animatemotion', 'animatetransform',
  // 混進 SVG 的 HTML 元素：meta 可以讓整頁跳走。播放器另外把不屬於 SVG 的元素全部拿掉
  'meta', 'iframe', 'object', 'embed', 'link', 'base', 'form', 'img', 'video', 'audio', 'template'];

/** 「字數」：去掉空白後的 Unicode code point 數。 */
export const charCount = (s: unknown): number => Array.from(String(s).replace(/\s/g, '')).length;

/** 放進 HTML 或 SVG 的文字。 */
export const escapeHtml = (s: unknown): string => String(s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** 是有內容的字串；只有空白的不算。 */
export const nonEmpty = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';

// ---- 匯入的教材：白板頁先擋、server 再驗一次，規則只有這一份 ----

/** 接受的副檔名與對應的 mimeType。 */
export const MATERIAL_TYPES: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  txt: 'text/plain',
  md: 'text/markdown',
};

/** 一份教材的檔案最大多少。 */
export const MATERIAL_MAX_MB = 20;
/** 同上，換成位元組。 */
export const MATERIAL_MAX_BYTES = MATERIAL_MAX_MB * 1024 * 1024;
/** 檔案太大的說明；終端機那邊用這一句。 */
export const MATERIAL_TOO_BIG = `檔案太大：單檔最多 ${MATERIAL_MAX_MB} MB`;
/** 白板頁先擋下來時的說明，照介面的語言。 */
const MATERIAL_REFUSALS: Record<Language, { unsupported(name: string): string; tooBig: string; scheme: string; url: string }> = {
  'zh-Hant': {
    unsupported: (name) => `只接受 PDF、圖片（png、jpg、jpeg、webp、gif）、純文字（txt、md），收到「${name}」`,
    tooBig: MATERIAL_TOO_BIG,
    scheme: '網址要以 http:// 或 https:// 開頭', url: '網址不合法',
  },
  en: {
    unsupported: (name) => `Only PDFs, images (png, jpg, jpeg, webp, gif) and plain text (txt, md) work; got “${name}”`,
    tooBig: `That file is too big. The limit is ${MATERIAL_MAX_MB} MB per file.`,
    scheme: 'The link has to start with http:// or https://', url: 'That link isn’t valid',
  },
};

/** 路徑的最後一段（/ 或 \ 之後）。 */
export const baseName = (name: unknown): string => String(name).split(/[\\/]/).at(-1) ?? '';

/** 檔名的副檔名（小寫、不含點）；沒有時是空字串。 */
export const fileExt = (name: unknown): string => {
  const m = /\.([^./\\]+)$/.exec(String(name));
  return m ? m[1].toLowerCase() : '';
};

/** 不用打開就看得出來收不下的檔案；可以收時 null。 */
export function materialFileCode(name: string, size: number): 'unsupported' | 'too_big' | null {
  if (!Object.hasOwn(MATERIAL_TYPES, fileExt(name))) return 'unsupported';
  return size > MATERIAL_MAX_BYTES ? 'too_big' : null;
}

/** 上傳的檔案哪裡不合格；合格回傳 null。 */
export function materialFileProblem(name: string, size: number, language = DEFAULT_LANGUAGE): string | null {
  const say = MATERIAL_REFUSALS[language];
  const code = materialFileCode(name, size);
  if (code === 'unsupported') return say.unsupported(baseName(name));
  return code && say.tooBig;
}

/** 貼上的網址哪裡不合格；合格回傳 null。只接受 http:// 與 https://。 */
export function materialUrlProblem(url: unknown, language = DEFAULT_LANGUAGE): string | null {
  const say = MATERIAL_REFUSALS[language];
  const s = typeof url === 'string' ? url.trim() : '';
  if (!/^https?:\/\//i.test(s)) return say.scheme;
  try {
    if (!new URL(s).hostname) return say.url;
  } catch {
    return say.url;
  }
  return null;
}
