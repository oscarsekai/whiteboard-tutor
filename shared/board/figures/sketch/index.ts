// 結構圖的檢查：SVG，與照 data-layer 群組逐步講解的每一步。
import { outerLayers, svgProblems } from '../../svg.ts';
import { stepProblems, type FigureCheck } from '../figure.ts';

const SHAPE = '{layer, words}';

/** 結構圖怎麼檢查。副作用：無。 */
export const sketch: FigureCheck = {
  problems: ({ svg }) => (typeof svg === 'string' ? svgProblems(svg) : ['sketch 要帶 svg']),
  walk({ walk, svg }, { limits }) {
    if (!Array.isArray(walk) || !walk.length) return [`walk 要是非空陣列，每項是 ${SHAPE}`];
    const layers = outerLayers(String(svg ?? ''));
    const known = layers.join('、') || '（沒有群組）';
    const used = new Set<unknown>();
    return stepProblems(walk, SHAPE, limits, ({ layer }, at) => {
      const p: string[] = [];
      const count = layers.filter((x) => x === layer).length;
      if (!count) p.push(`${at}的 layer ${JSON.stringify(layer)} 不是圖裡最外層的 data-layer 群組，只有：${known}`);
      else if (count > 1) p.push(`${at}的 layer「${layer}」在圖裡有 ${count} 個同名群組，名稱要唯一`);
      if (used.has(layer)) p.push(`${at}的 layer「${layer}」重複`);
      used.add(layer);
      return p;
    });
  },
  replacesPlaceholder: true,
};
