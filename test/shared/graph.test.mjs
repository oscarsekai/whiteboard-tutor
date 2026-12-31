// 函數圖的 SVG 字串在 Node 也產得出來，不靠播放器打包時的順序。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { graphSvg } from '../../shared/board/plot/graph.ts';

test('函數圖帶座標軸名稱、曲線與點的標籤：文字都轉成安全的寫法', () => {
  const svg = graphSvg(
    {
      xRange: [0, 4], yRange: [0, 4], xLabel: '時間 <秒>', yLabel: 'A & B', curves: [{ expr: 'x', color: 'blue', label: '"直線"' }],
      points: [{ x: 1, y: 1, label: '<起點>' }],
    },
    'g',
  );
  for (const text of ['時間 &lt;秒&gt;', 'A &amp; B', '&quot;直線&quot;', '&lt;起點&gt;']) assert.ok(svg.includes(`>${text}</text>`), text);
});
