// 函數圖：維持精確的程式繪製，不換成手繪版；曲線一條一條描出來，最後才出現點。
import { graphSvg, isGraph } from '../../../shared/board/plot/graph.ts';
import { ALONG_LINE, anim, FADE_IN, hash, penFollow, shapePoint } from '../../ink/pen.ts';
import type { MakeFigure } from '../figure.ts';
import { addCaption, fadeIn, putSvg, svgIn } from '../tools.ts';

const CURVE_MS = 600;

export const plot: MakeFigure = ({ speed }) => ({
  draw(it) {
    const { el, cmd } = it;
    // 繞過驗證寫進檔案的不合格函數圖不畫，只留說明
    if (isGraph(cmd.plot)) putSvg(it, graphSvg(cmd.plot, `wbg-${hash(String(cmd.id))}-${cmd.turn}-${cmd.n}`));
    addCaption(it, cmd.caption);
    return { el, animate() {
      const shown = svgIn(it);
      if (!shown) return [fadeIn(it, speed())];
      const each = CURVE_MS / speed();
      const curves = [...shown.querySelectorAll<SVGGeometryElement>('.wb-curve')];
      const motions = curves.map((c, i) => anim(c, ALONG_LINE, each, each * i, 'ease-in-out'));
      if (curves.length) motions.push(penFollow(el, each * curves.length, (p) => {
        const k = Math.min(curves.length - 1, Math.floor(p * curves.length));
        const { x, y } = curves[k].getPointAtLength(curves[k].getTotalLength() * (p * curves.length - k));
        return shapePoint(el, curves[k], x, y);
      }));
      const points = shown.querySelector('.wb-points');
      if (points) motions.push(anim(points, FADE_IN, 300 / speed(), each * curves.length));
      return motions;
    } };
  },
});
