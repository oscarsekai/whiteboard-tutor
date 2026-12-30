// 教案驗證與寫入。
import path from 'node:path';
import { FILES, hasEnded, LessonError, readBlueprint, readEvents, readLessonHead, writeFileAtomic } from '../library/store.mjs';
import { readHome } from '../library/home-record.ts';
import { DEFAULT_LANGUAGE, lessonLanguage } from '../../shared/rules.mjs';

/** 教案的段落與順序，照課程的語言；畫面直接顯示這些標題。 */
const SECTIONS = {
  'zh-Hant': {
    goal: '學完能做到什麼',
    opening: '從哪個問題開始',
    example: '一路用的例子',
    outline: '講解順序和配圖',
    mistakes: '容易想錯的地方',
    newCase: '換個情境考你',
    sources: '查證來源',
    solution: '完整解答',
  },
  en: {
    goal: 'What you will be able to do',
    opening: 'The question we start with',
    example: 'The example we keep using',
    outline: 'Teaching order and pictures',
    mistakes: 'Easy mistakes',
    newCase: 'Try it in a new situation',
    sources: 'Sources',
    solution: 'Full solution',
  },
};
/** 這種語言的教案標題，照順序。 */
export const planTitles = (language) => Object.values(SECTIONS[language]);

/** 學習者在教案裡、停下來的原因裡會看到的字。 */
const TEXTS = {
  'zh-Hant': {
    notSearched: '未上網查證',
    solutionLater: '下課後就看得到解答',
    planLater: '下課後就看得到完整教案',
    hidden: { homework: '老師程式的訊息可能寫著解答，下課前不顯示。', exam: '老師程式的訊息可能寫著考題或答案，下課前不顯示。' },
    preface: (first) => `第一個標題「## ${first}」之前不能有文字`,
    missing: (title) => `缺少段落「## ${title}」`,
    repeated: (title, n) => `段落「## ${title}」出現 ${n} 次，只能一次`,
    empty: (title) => `段落「## ${title}」是空的`,
    extra: (title, titles) => `多了段落「## ${title}」，只能有：${titles.join('、')}`,
    order: (n, wanted, got) => `段落順序不對：第 ${n} 段要是「## ${wanted}」，收到「## ${got}」`,
  },
  en: {
    notSearched: 'Not checked online',
    solutionLater: 'You can see the solution after class',
    planLater: 'You can see the full lesson plan after class',
    hidden: { homework: 'The AI’s message may contain the solution, so it stays hidden until class ends.', exam: 'The AI’s message may contain questions or answers, so it stays hidden until class ends.' },
    preface: (first) => `Nothing may come before the first heading “## ${first}”`,
    missing: (title) => `Missing section “## ${title}”`,
    repeated: (title, n) => `Section “## ${title}” appears ${n} times; it may appear only once`,
    empty: (title) => `Section “## ${title}” is empty`,
    extra: (title, titles) => `Extra section “## ${title}”; the only sections allowed are: ${titles.join(', ')}`,
    order: (n, wanted, got) => `Sections are out of order: section ${n} must be “## ${wanted}”, got “## ${got}”`,
  },
};
/** 沒有上網查證時，來源那一段寫的字。 */
export const notSearched = (language) => TEXTS[language].notSearched;

/** `## ` 開頭的一行是段落標題，回傳標題文字；不是時 null。驗證和藏答案用同一種切法，通過驗證的就藏得到。 */
const titleOf = (line) => /^##(?!#)\s*(.*?)\s*$/.exec(line)?.[1] ?? null;

/** 程式碼框裡的也算：寧可請老師改寫，也不要讓答案躲進別的段落。 */
function sectionsOf(text) {
  const before = [];
  const sections = [];
  for (const line of text.split(/\r?\n/)) {
    const title = titleOf(line);
    if (title !== null) sections.push({ title, lines: [] });
    else (sections.at(-1)?.lines ?? before).push(line);
  }
  return { before, sections };
}
const sectionOf = (text, title) => sectionsOf(text).sections.find((s) => s.title === title)?.lines ?? [];

/** 這一行是不是這種語言的教案標題；用來看老師開始寫了沒。 */
export const isPlanTitle = (line, language) => planTitles(language).includes(titleOf(line));

/** 拿掉第一個標題之前的文字；沒有標題就照原樣。 */
export function withoutPreface(text) {
  const lines = text.split('\n');
  return lines.slice(Math.max(0, lines.findIndex((l) => titleOf(l) !== null))).join('\n');
}

/** 回傳問題清單；空陣列代表合格。 */
export function checkBlueprint(text, language = DEFAULT_LANGUAGE) {
  const TITLES = planTitles(language);
  const say = TEXTS[language];
  const { before, sections } = sectionsOf(text);
  const problems = [];
  if (before.some((l) => l.trim())) problems.push(say.preface(TITLES[0]));
  const found = sections.map((s) => s.title);
  for (const title of TITLES) {
    const mine = sections.filter((s) => s.title === title);
    if (!mine.length) problems.push(say.missing(title));
    else if (mine.length > 1) problems.push(say.repeated(title, mine.length));
    else if (!mine[0].lines.some((l) => l.trim())) problems.push(say.empty(title));
  }
  for (const title of new Set(found)) if (!TITLES.includes(title)) problems.push(say.extra(title, TITLES));
  const known = found.filter((t) => TITLES.includes(t));
  if (known.length === TITLES.length && !problems.length) {
    const wrong = known.findIndex((t, i) => t !== TITLES[i]);
    if (wrong >= 0) problems.push(say.order(wrong + 1, TITLES[wrong], known[wrong]));
  }
  return problems;
}

/** 教案不合格的說明裡，多出來的標題是老師自己取的，裡面可能就有答案：換成沒有標題的說法。兩種語言都認。 */
export const withoutExtraTitles = (detail) => detail.replace(/多了段落「.*」，/g, '多了別的段落，').replace(/Extra section “.*”;/g, 'There is an extra section;');

/** 「查證來源」那一段的每一行，去掉清單符號。 */
export const sourceLines = (text, language) => sectionOf(text, SECTIONS[language].sources).map((l) => l.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, '').trim()).filter(Boolean);

/** 改寫「查證來源」那一段的每一行，其他文字不動。 */
export function mapSources(text, language, change) {
  let inside = false;
  return text.split('\n').map((line) => {
    const title = titleOf(line);
    if (title !== null) inside = title === SECTIONS[language].sources;
    return inside && title === null ? change(line) : line;
  }).join('\n');
}

const heading = (title) => `## ${title}`;

/** 「完整解答」換成一句說明，其他文字不動。 */
function withoutSolution(text, language) {
  let hiding = false;
  return text.split(/\r?\n/).flatMap((line) => {
    const title = titleOf(line);
    if (title !== null) hiding = title === SECTIONS[language].solution;
    if (!hiding) return [line];
    return title === null ? [] : [line, '', TEXTS[language].solutionLater];
  }).join('\n');
}

/**
 * 準備考試的課下課前給學習者看的：目標的第一行，加上看得出只是來源的那幾行；其他地方都可能有題目或答案。
 * 用「只留列出的」：老師把題目寫在哪一段，都不會漏出去。
 */
function examOutline(text, language, materials) {
  const titles = SECTIONS[language];
  const goal = sectionOf(text, titles.goal).find((l) => l.trim()) ?? '';
  const isSource = (line) => /^https?:\/\/\S+$/i.test(line) || line === notSearched(language) || materials.includes(line);
  return [heading(titles.goal), goal, '', heading(titles.sources), ...sourceLines(text, language).filter(isSource).map((l) => `- ${l}`), '', TEXTS[language].planLater].join('\n');
}

/** 下課前要藏答案的模式，教案怎麼收。不在表裡的模式不藏。 */
const HIDING = { homework: withoutSolution, exam: examOutline };

/** 這堂課現在要不要藏起答案：解一道題、準備考試的課，還沒下課或正在再繼續上。 */
export const answersHidden = (mode, events, reopened = false) => Object.hasOwn(HIDING, mode) && (!hasEnded(events) || reopened);

/** 藏起答案時，停下來的原因改說的那一句；只在 answersHidden 為真時用。 */
export const hiddenDetail = (mode, language) => TEXTS[language].hidden[mode];

/** 這堂課附上的教材叫什麼：首頁附的、上課中匯入的，和終端機開課時給的檔案。 */
function materialNames(dir, head, events) {
  const given = (head.sources ?? []).flatMap((s) => [s, path.basename(s)]);
  const imported = events.map((e) => e.material?.name);
  return [...(readHome(dir)?.materials ?? []).map((m) => m.name), ...given, ...imported].filter((n) => typeof n === 'string').map((n) => n.trim()).filter(Boolean);
}

/**
 * 給學習者看的教案；還沒寫好時 null。下課前，解題課沒有解答，準備考試的課只有目標和來源；老師那邊要用 readBlueprint 讀完整的。
 * reopened：在網頁按了「再繼續上」、還沒發問，課堂紀錄上仍是下課。
 */
export function learnerBlueprint(dir, { reopened = false } = {}) {
  const text = readBlueprint(dir);
  if (text === null) return null;
  const head = readLessonHead(dir);
  const events = readEvents(dir);
  return answersHidden(head.mode, events, reopened) ? HIDING[head.mode](text, lessonLanguage(head), materialNames(dir, head, events)) : text;
}

/** `plan`：合格才寫入；驗證失敗或寫到一半失敗時原檔不變。 */
export function writeBlueprint(dir, text) {
  const problems = checkBlueprint(text, lessonLanguage(readLessonHead(dir)));
  if (problems.length) throw new LessonError(`教案不合格：\n- ${problems.join('\n- ')}`);
  writeFileAtomic(path.join(dir, FILES.blueprint), text);
}
