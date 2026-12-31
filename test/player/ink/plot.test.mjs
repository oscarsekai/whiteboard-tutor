// 函數圖：座標、格線、裁切、漸近線。
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { choices } from '../../helpers.mjs';
import { liveSession, closeBrowser } from '../../browser.mjs';

after(closeBrowser);
const item = (id) => `.wb-item[data-id="${id}"]`;
/** 解析 path 的 d，回傳每個頂點。 */
const vertices = (d) => [...d.matchAll(/[ML]([-\d.]+) ([-\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
const near = (pts, [x, y], tol = 1) => pts.some(([px, py]) => Math.hypot(px - x, py - y) <= tol);

test('T26 函數圖座標、格線、裁切；tan 在漸近線斷開', async () => {
  const s = await liveSession();
  try {
    s.turn([
      { do: 'note', id: 'w', html: '<p>交點</p>', board: 'redis_arch', place: 'body', title: 'Redis 架構' },
      { do: 'show', id: 'g', as: 'plot', board: 'redis_arch',
        plot: { xRange: [-4, 4], yRange: [-2, 12], curves: [{ expr: 'x^2', color: 'blue' }, { expr: '2*x+3', color: 'red' }],
        points: [{ x: -1, y: 1 }, { x: 3, y: 9 }] } },
      { do: 'show', id: 't', as: 'plot', board: 'redis_arch',
        plot: { xRange: [-3, 3], yRange: [-5, 5], curves: [{ expr: 'tan(x)', color: 'green' }] } },
      choices(),
    ]);
    await s.page.waitForSelector(`${item('t')} .wb-curve`);
    const g = await s.page.locator(item('g')).evaluate((el) => ({
      viewBox: el.querySelector('svg').getAttribute('viewBox'),
      curves: [...el.querySelectorAll('.wb-curve')].map((p) => ({ color: p.getAttribute('stroke'), d: p.getAttribute('d'),
        clip: p.closest('[clip-path]')?.getAttribute('clip-path') })),
      points: [...el.querySelectorAll('.wb-point')].map((c) => [Number(c.getAttribute('cx')), Number(c.getAttribute('cy'))]),
      gx: [...el.querySelectorAll('.wb-grid-x')].map((l) => Number(l.dataset.value)),
      gy: [...el.querySelectorAll('.wb-grid-y')].map((l) => Number(l.dataset.value)),
      clipRect: (() => { const r = el.querySelector('clipPath rect');
        return ['x', 'y', 'width', 'height'].map((a) => Number(r.getAttribute(a))); })(),
    }));
    assert.equal(g.viewBox, '0 0 680 380');
    const blue = g.curves.find((c) => c.color === '#2563A8');
    const red = g.curves.find((c) => c.color === '#B4472A');
    assert.ok(near(vertices(blue.d), [506, 202.9]), '藍線通過 (506, 202.9)');
    assert.ok(near(vertices(red.d), [506, 134.3]), '紅線通過 (506, 134.3)');
    assert.equal(g.points.length, 2);
    assert.ok(near(g.points, [281, 271.4]) && near(g.points, [581, 88.6]), JSON.stringify(g.points));
    assert.deepEqual(g.gx, [-4, -3, -2, -1, 0, 1, 2, 3, 4]);
    assert.deepEqual(g.gy, [-2, 0, 2, 4, 6, 8, 10, 12]);
    // y > 12 的部分由繪圖區 clipPath 裁掉
    assert.match(blue.clip, /^url\(#.+\)$/);
    assert.deepEqual(g.clipRect, [56, 20, 600, 320]);
    const clipped = await s.page.locator(item('g')).evaluate((el) => {
      const svg = el.querySelector('svg');
      const p = el.querySelector('.wb-curve[data-color="blue"]');
      const pt = svg.createSVGPoint();
      pt.x = 86; pt.y = 10; // x≈-3.8、y 遠超過 12：在繪圖區外
      const inStroke = p.isPointInStroke(pt);
      const top = svg.getBoundingClientRect();
      const k = top.width / 680;
      const hit = document.elementFromPoint(top.left + 86 * k, top.top + 10 * k);
      return { inStroke, hitIsCurve: hit === p };
    });
    assert.equal(clipped.hitIsCurve, false);
    const tan = await s.page.locator(`${item('t')} .wb-curve`).getAttribute('d');
    const subpaths = tan.split('M').filter(Boolean).length;
    assert.ok(subpaths >= 3, `tan 斷成 ${subpaths} 段`);
    // 沒有一段直線從圖的上緣直接連到下緣
    const pts = tan.split('M').filter(Boolean).map((sp) => vertices('M' + sp));
    for (const seg of pts) for (let i = 1; i < seg.length; i++) {
      const [a, b] = [seg[i - 1][1], seg[i][1]];
      assert.ok(!((a <= 20 && b >= 340) || (a >= 340 && b <= 20)), '沒有從上緣外直接連到下緣外的直線');
    }
  } finally {
    await s.close();
  }
});
