// 邊畫邊講：結構圖用筆一筆一筆畫；show 帶 walk 時一句講解配一部分，講到哪畫到哪。
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { makeHome, newLesson, jsonl, choices, write, say, sleep, commands, skillDir } from '../../helpers.mjs';
import { liveSession, closeBrowser } from '../../browser.mjs';

after(closeBrowser);

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300">
<line id="base" x1="20" y1="280" x2="380" y2="280" stroke="#2A3140" stroke-width="2"/>
<g data-layer="發文端" id="p1"><rect id="r1" x="20" y="20" width="110" height="60" fill="#EFF8FF" stroke="#2563A8" stroke-width="3"/>
<text id="t1" x="40" y="60" font-size="22">發文</text></g>
<g data-layer="佇列" id="p2"><path id="dash" d="M130 50 L250 50" fill="none" stroke="#B4472A" stroke-width="2" stroke-dasharray="6 5"/>
<rect id="r2" x="250" y="20" width="110" height="60" fill="none" stroke="#3B7D4F" stroke-width="3"/></g>
</svg>`;
const STEPS = [{ layer: '發文端', words: '先看發文端，貼文從這裡出來。' }, { layer: '佇列', words: '接著排進佇列，等著一封一封寫。' }];
const sketch = (extra = {}) => ({ do: 'show', id: 'd', as: 'sketch', caption: '推送', svg: SVG, board: 'sp', title: '推送', ...extra });
const shownIn = (page) => page.evaluate(() => {
  const seen = (el) => {
    if (!el) return null;
    if (getComputedStyle(el).visibility === 'hidden') return false;
    for (let n = el; n
      && !n.classList.contains('wb-item'); n = n.parentElement) if (Number(getComputedStyle(n).opacity) < 0.05) return false;
    return true;
  };
  return Object.fromEntries(['base', 'r1', 't1', 'dash', 'r2'].map((id) => [id, seen(document.querySelector(`.wb-figure #${id}`))]));
});
const said = (page, text) =>
  page.waitForFunction((t) => document.querySelector('.wb-transcript').textContent === t, text, { timeout: 10000, polling: 10 });

test('T106 walk 的驗證：結構圖的 layer 是最外層群組、不重複，words 有字且不超過 120 字；函數圖不能帶', () => {
  const h = makeHome();
  const dir = newLesson(h);
  const send = (cmd) => h.run(['turn', dir, '-'], { input: jsonl([cmd, choices()]) });
  const rejects = (extra, re) => {
    const r = send(sketch(extra));
    assert.notEqual(r.status, 0, JSON.stringify(extra));
    assert.match(r.stderr, re);
  };
  rejects({ walk: [{ layer: '沒有這組', words: 'x' }] }, /沒有這組[\s\S]*發文端、佇列/);
  rejects({ walk: [STEPS[0], STEPS[0]] }, /重複/);
  rejects({ walk: [{ layer: '發文端', words: '' }] }, /words/);
  rejects({ walk: [{ layer: '發文端', words: '字'.repeat(121) }] }, /120/);
  rejects({ walk: [] }, /walk/);
  rejects({ walk: [null] }, /walk/);
  rejects({ svg: SVG.replace('</svg>', '<g data-layer="外"><g data-layer="內"/></g></svg>'), walk: [{ layer: '內', words: 'x' }] }, /最外層/);
  rejects({ svg: SVG.replace('佇列', '發文端'), walk: [STEPS[0]] }, /同名/);
  rejects({ as: 'plot', svg: undefined, plot: { xRange: [0, 1], yRange: [0, 1], curves: [{ expr: 'x', color: 'blue' }] }, walk: STEPS },
    /walk/);
  assert.equal(commands(dir).length, 0);
  const ok = send(sketch({ walk: STEPS }));
  assert.equal(ok.status, 0, ok.stderr);
});

test('T107 講到哪畫到哪：每句講解開始才畫那一部分，前一句講完才換下一句；有筆；最後才出現選項', async () => {
  const s = await liveSession({ query: '?cps=8&wcps=1000', width: 1440, noRough: true });
  try {
    s.turn([say('看圖'), sketch({ walk: STEPS }), choices()]);
    await said(s.page, STEPS[0].words);
    await sleep(60);
    let v = await shownIn(s.page);
    assert.deepEqual([v.base, v.dash, v.r2], [true, false, false], JSON.stringify(v));
    await s.page.waitForSelector('.wb-figure .wb-pen', { state: 'attached', timeout: 1000 });
    assert.equal(v.t1, false, '標籤在框線畫好後才出現');
    await said(s.page, STEPS[1].words);
    await sleep(60);
    v = await shownIn(s.page);
    assert.deepEqual([v.r1, v.t1, v.r2], [true, true, false], JSON.stringify(v));
    assert.equal(await s.page.locator('.wb-choice').count(), 0);
    await s.page.waitForSelector('.wb-choice', { timeout: 10000 });
    v = await shownIn(s.page);
    assert.ok(Object.values(v).every(Boolean), JSON.stringify(v));
    // 畫完還原：圖跟原本寫的一樣，沒有留下動畫用的東西
    assert.equal(await s.page.locator('.wb-figure .wb-pen').count(), 0);
    assert.equal(
      await s.page.locator('.wb-figure #dash')
      .evaluate((el) => `${el.getAttribute('stroke-dasharray')}|${el.getAttribute('style') ?? ''}`), '6 5|');
    assert.equal(await s.page.locator('.wb-figure svg path, .wb-figure svg rect, .wb-figure svg line').count(), 4);
    assert.deepEqual(s.errors, []);
  } finally {
    await s.close();
  }
});

test('T108 線條是一段一段長出來的，不是整條淡入', async () => {
  const s = await liveSession({ query: '?cps=3&wcps=1000', width: 1440, noRough: true });
  try {
    s.turn([sketch({ walk: STEPS }), choices()]);
    await said(s.page, STEPS[0].words);
    const lens = await s.page.evaluate(async () => {
      const out = [];
      const t0 = performance.now();
      while (performance.now() - t0 < 900) {
        const el = document.querySelector('.wb-figure #r1');
        const n = parseFloat(getComputedStyle(el).strokeDasharray);
        if (getComputedStyle(el).visibility !== 'hidden' && n) out.push(n);
        await new Promise((r) => setTimeout(r, 30));
      }
      return out;
    });
    assert.ok(new Set(lens.map(Math.round)).size >= 5, JSON.stringify(lens));
    assert.ok(lens.every((n, i) => i === 0 || n >= lens[i - 1] - 0.01), JSON.stringify(lens));
  } finally {
    await s.close();
  }
});

test('T109 畫到一半打斷：圖立刻補完，不再講剩下的；重新整理後圖完整、面板是最後一句講解', async () => {
  const s = await liveSession({ query: '?cps=3&wcps=1000', width: 1440, noRough: true });
  try {
    s.turn([sketch({ walk: STEPS }), choices()]);
    await said(s.page, STEPS[0].words);
    await sleep(200);
    await s.page.locator('.wb-input input').fill('等一下');
    await s.page.locator('.wb-input input').press('Enter');
    await sleep(200);
    let v = await shownIn(s.page);
    assert.ok(Object.values(v).every(Boolean), JSON.stringify(v));
    assert.equal(await s.page.locator('.wb-pen').count(), 0);
    assert.equal(await s.page.locator('.wb-choice').count(), 0);
    s.turn([say('你說'), sketch({ walk: STEPS }), choices()]);
    await said(s.page, STEPS[0].words);
    await s.page.reload();
    await s.page.waitForSelector('.wb-choice');
    v = await shownIn(s.page);
    assert.ok(Object.values(v).every(Boolean), JSON.stringify(v));
    assert.equal(await s.page.locator('.wb-transcript').innerText(), STEPS[1].words);
    assert.deepEqual(s.errors, []);
  } finally {
    await s.close();
  }
});

test('T110 按空白鍵：畫完目前這部分，再按結束這句，接著畫下一部分；暫停時筆停住', async () => {
  const s = await liveSession({ query: '?cps=2&wcps=1000', width: 1440, noRough: true });
  try {
    s.turn([sketch({ walk: STEPS }), choices()]);
    await said(s.page, STEPS[0].words);
    await sleep(150);
    await s.page.locator('.wb-pause').click();
    const at = () => s.page.locator('.wb-figure .wb-pen').evaluate((el) => el.style.transform);
    const a = await at();
    await sleep(200);
    assert.equal(await at(), a);
    await s.page.locator('.wb-pause').click();
    await s.page.locator('.wb-pause').blur();
    await s.page.keyboard.press('ArrowRight');
    await sleep(80);
    const v = await shownIn(s.page);
    assert.deepEqual([v.r1, v.t1, v.r2], [true, true, false], JSON.stringify(v));
    assert.equal(await s.page.locator('.wb-transcript').innerText(), STEPS[0].words);
    await s.page.keyboard.press('ArrowRight');
    await said(s.page, STEPS[1].words);
  } finally {
    await s.close();
  }
});

test('T111 手繪版也是一筆一筆畫，畫完還原成完整的圖；沒寫 walk 的圖照順序自己畫完', async () => {
  const s = await liveSession({ query: '?cps=8&wcps=1000', width: 1440 });
  try {
    s.turn([write('a', '<p>甲</p>', 'sp', '推送'), sketch(), say('畫完才講'), choices()]);
    await s.page.waitForSelector('.wb-figure .wb-pen', { state: 'attached', timeout: 8000 });
    await said(s.page, '畫完才講');
    assert.equal(await s.page.locator('.wb-pen').count(), 0);
    const left = await s.page.locator('.wb-figure svg')
      .evaluate((svg) =>
      [...svg.querySelectorAll('*')].filter((el) =>
      el.style.visibility || el.style.opacity || el.style.strokeDasharray || el.dataset.stroke !== undefined).length);
    assert.equal(left, 0);
    assert.deepEqual(s.errors, []);
  } finally {
    await s.close();
  }
});

test('T112 SKILL.md 與 whiteboard-dsl.md 寫出 walk 怎麼用', () => {
  for (const f of ['SKILL.md', 'references/whiteboard-dsl.md']) {
    const text = fs.readFileSync(path.join(skillDir, f), 'utf8');
    assert.match(text, /`walk`/, f);
    assert.match(text, /講到哪畫到哪/, f);
  }
});
