// 互動圖的檢查：完整的圖、老師一步一步的操作、占位、數量。數值與狀態句的規則另外在 shared/board/interactive.ts，事件與播放器也要用。
import { nonEmpty } from '../../../rules.ts';
import type { Fields } from '../../fields.ts';
import { isPlaceholder, valuesProblem } from '../../interactive.ts';
import { svgProblems } from '../../svg.ts';
import { stepProblems, type FigureCheck } from '../figure.ts';
import { htmlProblems } from './html.ts';

/** 畫布像素的範圍。 */
const HEIGHT = [240, 480];
const STEPS_MAX = 4;
const PER_TURN = 1;
const PER_LESSON = 3;
const SHAPE = '{set, words}';
const PLACEHOLDER_FIELDS = ['do', 'as', 'soon', 'id', 'board', 'title', 'caption'];

const captionProblems = (c: Fields): string[] => (nonEmpty(c.caption) ? [] : ['play 要帶 caption（一句話說這張圖在調什麼）']);
const ids = (list: Fields[]): Set<unknown> => new Set(list.map((c) => c.id));

export const play: FigureCheck = {
  problems(c, { syntaxProblem }) {
    const p = captionProblems(c);
    const [min, max] = HEIGHT;
    if (typeof c.height !== 'number' || !Number.isInteger(c.height) || c.height < min || c.height > max) {
      p.push(`height 要是 ${min} 到 ${max} 的整數，收到 ${JSON.stringify(c.height)}`);
    }
    if (nonEmpty(c.html)) p.push(...htmlProblems(c.html, syntaxProblem));
    else p.push('play 要帶 html（互動圖的內容）');
    return [...p, ...(typeof c.svg === 'string' ? svgProblems(c.svg) : ['play 要帶 svg（互動圖不能用時顯示的靜態圖）'])];
  },
  walk({ walk }, { limits }) {
    if (!Array.isArray(walk) || !walk.length || walk.length > STEPS_MAX) return [`walk 要是 1 到 ${STEPS_MAX} 項的陣列，每項是 ${SHAPE}`];
    return stepProblems(walk, SHAPE, limits, ({ set }, at) => {
      const problem = valuesProblem(set);
      return problem ? [`${at}的 set ${problem}`] : [];
    });
  },
  placeholder(c, { part, prev }) {
    const p = captionProblems(c);
    if (!part) p.push('占位（soon）只能放在前段（turn --part）');
    const extra = Object.keys(c).filter((k) => !PLACEHOLDER_FIELDS.includes(k));
    if (extra.length) p.push(`占位不能帶 ${extra.join('、')}，後段再用同一個 id 送完整的圖`);
    if (prev) p.push(`id ${c.id} 已經出現過，占位只能用沒出現過的 id；改寫已經有的圖不用送占位`);
    return p;
  },
  quota: {
    perTurn: PER_TURN, perLesson: PER_LESSON,
    // 都算 id；占位算進這回合，換成完整的互動圖才算進這堂課
    problems(incoming, { history, turn }) {
      const p: string[] = [];
      const mine = ids([...history.filter((c) => c.turn === turn), ...incoming]);
      if (mine.size > PER_TURN) p.push(`一回合最多 ${PER_TURN} 個互動圖（這回合用了 ${[...mine].join('、')}）`);
      const before = ids(history.filter((c) => !isPlaceholder(c)));
      if (new Set([...before, ...ids(incoming)]).size > PER_LESSON) {
        p.push(`一堂課最多 ${PER_LESSON} 個互動圖（已經用了 ${[...before].join('、')}），改寫這幾個可以`);
      }
      return p;
    },
  },
};
