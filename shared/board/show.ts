// 圖（show）的檢查：四種圖各自的欄位，和邊畫邊講的每一步。只有純函式：沒有副作用、不丟錯。
import { charCount, nonEmpty } from '../rules.ts';
import { INTERACTIVE, valuesProblem } from './interactive.ts';
import { interactiveProblems, placeholderProblems, type SyntaxProblem } from './interactive-check.ts';
import { graphProblems } from './plot/graph.ts';
import { outerLayers, svgProblems } from './svg.ts';

export const FIGURES = ['sketch', 'plot', 'picture', 'play'];
/** AI 插圖的限制。 */
export const PICTURE = { describeMax: 400, perTurn: 1, perLesson: 6 };

/** 還沒檢查過的一條指令。 */
export type Fields = Record<string, unknown>;
/** 不是物件時 null。 */
export const fieldsOf = (v: unknown): Fields | null => (v && typeof v === 'object' ? { ...v } : null);

/** 一段講稿（邊畫邊講的每一步也是）、write 的 task 最多幾字。 */
export interface WordLimits { words: number; task: number }

export interface ShowContext {
  limits: WordLimits;
  /** 是不是回合的前段。 */
  part: boolean;
  /** 同一個 id 之前的樣子；沒出現過是 undefined。 */
  prev: { placeholder: boolean } | undefined;
  syntaxProblem: SyntaxProblem;
}

/** 講的話：有字，而且不超過上限。 */
export function wordsProblems(at: string, words: unknown, limits: WordLimits): string[] {
  if (!nonEmpty(words)) return [`${at}要有 words（要講的話）`];
  return charCount(words) > limits.words ? [`${at}的 words 超過 ${limits.words} 字（${charCount(words)} 字）`] : [];
}

/** 老師操作互動圖的 walk：[{set, words}]。 */
function playWalkProblems(walk: unknown, limits: WordLimits): string[] {
  if (!Array.isArray(walk) || !walk.length || walk.length > INTERACTIVE.stepsMax) {
    return [`walk 要是 1 到 ${INTERACTIVE.stepsMax} 項的陣列，每項是 {set, words}`];
  }
  return walk.flatMap((step: unknown, i) => {
    const at = `walk 第 ${i + 1} 項`;
    const s = fieldsOf(step);
    if (!s) return [`${at}要是 {set, words}`];
    const problem = valuesProblem(s.set);
    return [...(problem ? [`${at}的 set ${problem}`] : []), ...wordsProblems(at, s.words, limits)];
  });
}

/** 邊畫邊講的 walk：[{layer, words}]，layer 是圖裡最外層群組的名稱。 */
function walkProblems(c: Fields, limits: WordLimits): string[] {
  if (c.as === 'play') return playWalkProblems(c.walk, limits);
  if (c.as !== 'sketch') return ['walk 只能用在 as 是 sketch 或 play 的圖'];
  if (!Array.isArray(c.walk) || !c.walk.length) return ['walk 要是非空陣列，每項是 {layer, words}'];
  const layers = outerLayers(String(c.svg ?? ''));
  const used = new Set<unknown>();
  return c.walk.flatMap((step: unknown, i) => {
    const at = `walk 第 ${i + 1} 項`;
    const s = fieldsOf(step);
    if (!s) return [`${at}要是 {layer, words}`];
    const p: string[] = [];
    const count = layers.filter((x) => x === s.layer).length;
    const known = layers.join('、') || '（沒有群組）';
    if (!count) p.push(`${at}的 layer ${JSON.stringify(s.layer)} 不是圖裡最外層的 data-layer 群組，只有：${known}`);
    else if (count > 1) p.push(`${at}的 layer「${s.layer}」在圖裡有 ${count} 個同名群組，名稱要唯一`);
    if (used.has(s.layer)) p.push(`${at}的 layer「${s.layer}」重複`);
    used.add(s.layer);
    return [...p, ...wordsProblems(at, s.words, limits)];
  });
}

function pictureProblems(describe: unknown): string[] {
  if (!nonEmpty(describe)) return ['picture 要帶 describe（描述畫面內容與要出現的標籤字）'];
  const size = charCount(describe);
  return size > PICTURE.describeMax ? [`picture 的 describe 最多 ${PICTURE.describeMax} 字（${size} 字）`] : [];
}

/** 這種圖自己的內容。 */
function figureProblems(c: Fields): string[] {
  if (c.as === 'plot') return graphProblems(c.plot);
  if (c.as === 'picture') return pictureProblems(c.describe);
  if (typeof c.svg === 'string') return svgProblems(c.svg);
  return [`${c.as} 要帶 svg${c.as === 'play' ? '（互動圖不能用時顯示的靜態圖）' : ''}`];
}

/** 一條 show 自己的欄位；id、board、title 跟 note 一起檢查。 */
export function showProblems(c: Fields, { limits, part, prev, syntaxProblem }: ShowContext): string[] {
  if (c.soon !== undefined) return placeholderProblems(c, { part, prev });
  const p: string[] = [];
  if (c.place !== undefined) p.push('show 不能帶 place：圖固定放在圖那一欄，place 只給 note 用');
  if (prev?.placeholder && c.as !== 'play' && c.as !== 'sketch') p.push(`${c.id} 是占位，只能換成 play 或 sketch`);
  if (c.caption !== undefined && typeof c.caption !== 'string') p.push('caption 要是字串');
  if (c.walk !== undefined) p.push(...walkProblems(c, limits));
  if (c.as === 'play') p.push(...interactiveProblems(c, syntaxProblem));
  return [...p, ...figureProblems(c)];
}
