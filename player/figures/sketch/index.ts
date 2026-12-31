// 結構圖：手繪風，用筆照順序畫；配了講解時講到哪一層畫到哪一層。
import { DRAW_CAP_MS, drawByPen, topLayers } from '../../ink/strokes.ts';
import type { MakeFigure } from '../figure.ts';
import { addCaption, fadeIn, putDiagram, svgIn } from '../tools.ts';
import './sketch.css';

// 講到這一層時，在這句講解的九成時間內畫完
const LAYER_PART = 0.9;

export const sketch: MakeFigure = ({ speed }) => {
  /** 還沒講到、先藏起來的群組。 */
  const hidden = new WeakSet<Element>();
  return {
    draw(it, silent) {
      const { el, cmd } = it;
      const maxMs = DRAW_CAP_MS / speed(); // 放上去時的速度；等手繪版時改速度不影響這個上限
      const rough = putDiagram(it, cmd.svg);
      addCaption(it, cmd.caption);
      const drawn = { el, animate({ later }: { later: { layer?: unknown }[] }) {
        const shown = svgIn(it);
        if (!shown) return [fadeIn(it, speed())];
        // 先畫不在 data-layer 群組裡的，接著最外層的群組照順序畫；配了講解、還沒講到的群組先藏著
        const waiting = new Set(later.map((step) => step.layer));
        const layers = topLayers(shown);
        const now = layers.filter((g) => !waiting.has(g.dataset.layer));
        for (const g of layers) {
          if (now.includes(g)) continue;
          hidden.add(g);
          g.style.opacity = '0';
        }
        const parts = [{ root: shown, skip: new Set(layers) }, ...now.map((root) => ({ root }))];
        return [drawByPen(el, parts, { speed: speed(), maxMs })];
      } };
      if (silent || !rough) return drawn;
      // 等手繪版換好再進場；等的時候先藏起來，不閃一下原圖
      el.style.visibility = 'hidden';
      return { ...drawn, ready: rough.then(() => { el.style.visibility = ''; }) };
    },
    /** 講到這一層了：把它畫出來。 */
    step(it, { layer }) {
      const shown = svgIn(it);
      const root = shown && topLayers(shown).find((g) => g.dataset.layer === layer);
      if (!root) return null;
      // 沒藏過的不動：重新整理時整張圖本來就是完整的，群組可能有老師自己寫的透明度
      if (hidden.delete(root)) root.style.opacity = '';
      return { el: it.el, animate: ({ ms }) =>
        [drawByPen(it.el, [{ root }], { speed: speed(), maxMs: ms === null ? DRAW_CAP_MS / speed() : ms * LAYER_PART })] };
    },
  };
};
