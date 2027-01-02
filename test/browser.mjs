// 白板頁測試共用：開 server、用 Chromium 開白板頁、送回合。
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { makeHome, newLesson, jsonl, sendTurn, sendTurnInBackground } from './helpers.mjs';
import { startServer } from './server-helpers.mjs';
import { TUTORS } from '../shared/rules.ts';

let browserPromise;
export function browser() {
  browserPromise ??= chromium.launch();
  return browserPromise;
}
export async function closeBrowser() {
  if (browserPromise) await (await browserPromise).close();
  browserPromise = undefined;
}

/** 讓結構圖手繪化一開始就失敗，直接顯示原圖：svg2roughjs 打包在網頁裡，擋它要用的瀏覽器功能。播放器自己沒有用到這一個。 */
export const withoutRough = (context) => context.addInitScript(() => {
  SVGSVGElement.prototype.createSVGTransformFromMatrix = () => { throw new Error('測試：不手繪化'); };
});

/**
 * 開一堂課、開 server、開白板頁。
 * 板書逐字寫出：query 沒帶 wcps 時補上 wcps=1000，讓不測書寫速度的測試跟以前一樣幾乎立刻寫完。
 * noRough：擋掉結構圖手繪化（svg2roughjs），測原圖的圖層與 id。
 */
export async function liveSession({
  query = '?cps=1000',
  plan = true,
  width = 1400,
  height = 900,
  title = 'Redis 為什麼快？',
  before,
  noRough = false,
} = {}) {
  if (!/[?&]wcps=/.test(query)) query += `${query.includes('?') ? '&' : '?'}wcps=1000`;
  const h = makeHome();
  const dir = newLesson(h, title, { plan });
  if (before) await before({ h, dir });
  const s = await startServer(h, dir);
  const context = await (await browser()).newContext({ viewport: { width, height } });
  if (noRough) await withoutRough(context);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e));
  await page.goto(s.url + query);
  await page.waitForSelector('.wb-dock');
  return {
    h, dir, s, page, context, errors,
    turn: (cmds, opts) => sendTurn(h, dir, cmds, opts),
    /** 同時開好幾堂課測的用這個：等的時候不卡住別堂課。 */
    turnInBackground: (cmds, opts) => sendTurnInBackground(h, dir, cmds, opts),
    /** 繞過驗證直接把指令寫進 commands.jsonl。 */
    writeRaw(cmds) {
      const existing = fs.existsSync(path.join(dir, 'commands.jsonl'))
        ? fs
            .readFileSync(path.join(dir, 'commands.jsonl'), 'utf8')
            .split('\n')
            .filter(Boolean)
            .map((l) => JSON.parse(l))
        : [];
      const turn = existing.reduce((m, c) => Math.max(m, c.turn), 0) + 1;
      fs.appendFileSync(path.join(dir, 'commands.jsonl'), jsonl(cmds.map((c, n) => ({ ...c, turn, n, closing: false }))));
    },
    async close() {
      await context.close();
      await this.s.stop();
    },
  };
}

/** 頁面上可見文字的狀態列、講稿列。 */
export const status = (page) => page.locator('.wb-status').innerText();
export const transcript = (page) => page.locator('.wb-transcript').innerText();

/**
 * 播放器的時間由測試推進，電腦忙不忙都走一樣多：講稿、書寫、逐筆畫圖都停著，推多少走多少。
 * 網路、鏡頭的移動動畫、斷線重連照真正的時間。advance(毫秒) 往前走；until(條件) 每次走 20 毫秒，走到成立；resume() 之後照真正的時間走。
 */
export async function ownClock(page) {
  await page.clock.install();
  await page.clock.pauseAt(Date.now() + 60_000);
  const advance = (ms) => page.clock.runFor(ms);
  return {
    advance,
    async until(fn, arg, what = '條件') {
      const deadline = Date.now() + 20_000;
      while (!await page.evaluate(fn, arg)) {
        if (Date.now() > deadline) throw new Error(`等不到：${what}`);
        await advance(20);
      }
    },
    resume: () => page.clock.resume(),
  };
}

/**
 * 等鏡頭與底部面板停下來：沒有正在跑的移動動畫，而且連續 10 格畫面都沒變。
 * 一格一格數，不用固定秒數：電腦忙的時候，動畫與重新排版會跟著畫面一起變慢。
 */
export const still = (page) => page.evaluate(() => new Promise((resolve) => {
  const world = document.querySelector('.wb-world');
  const where = () => JSON.stringify([getComputedStyle(world).transform,
    ...['.wb-viewport', '.wb-dock'].map((sel) => document.querySelector(sel)?.getBoundingClientRect())]);
  const moving = () => document.getAnimations().some((a) => a instanceof CSSTransition && a.playState === 'running');
  let [last, same] = ['', 0];
  const look = () => {
    const now = where();
    same = now === last && !moving() ? same + 1 : 0;
    last = now;
    if (same >= 10) resolve();
    else requestAnimationFrame(look);
  };
  look();
}));

/** 量一段時間內某個條件第一次成立的時間（毫秒）。 */
export async function timeUntil(page, fn, arg, timeout = 8000) {
  const t0 = Date.now();
  await page.waitForFunction(fn, arg, { timeout, polling: 10 });
  return Date.now() - t0;
}

/** 在頁面裡記錄時間點：板書或圖第一次出現（item）、講稿換成某段文字（say）。 */
export async function recordTimeline(page) {
  await page.evaluate(() => {
    window.__tl = [];
    const tr = document.querySelector('.wb-transcript');
    new MutationObserver((muts) => {
      const now = performance.now();
      for (const m of muts) {
        if (m.target === tr || tr.contains(m.target)) window.__tl.push({ kind: 'say', key: tr.textContent, t: now });
        for (const n of m.addedNodes)
          if (n.nodeType === 1 && n.classList.contains('wb-item')) window.__tl.push({ kind: 'item', key: n.dataset.id, t: now });
      }
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
  });
  return async (kind, key, timeout = 10000) => {
    await page.waitForFunction(([k, v]) => window.__tl.some((e) => e.kind === k && e.key === v), [kind, key], { timeout });
    return page.evaluate(([k, v]) => window.__tl.find((e) => e.kind === k && e.key === v).t, [kind, key]);
  };
}

/** T40：可見文字與 aria-label、title、placeholder 都在介面固定文字表裡（課程內容除外）。 */
// 介面文字：跟我來（R1）、舉手、不知道（R5）、正在為你畫圖…、插圖沒畫成（R8）
const UI_TEXTS = new Set(['自動', '手動', '1x', '1.5x', '2x', '教案', '結束課程', '收起', '回到題目', '打開對話框', '暫停', '繼續', '−', '+', '縮小', '放大',
  // 側欄
  '側欄', '打開側欄', '收起側欄', '這堂課的白板', '這堂課',
  '跟我來', '舉手', '不知道', '正在為你畫圖…', '插圖沒畫成',
  // 複測修正 F8：窄視窗的選單鈕
  '⋯',
  // 匯入教材
  '＋', '上傳檔案', '貼網址', '貼上網址（http:// 或 https://）', '交給老師', '取消',
  // 點區塊提問選單的標籤
  '提問',
  // 請學習者自己寫
  '寫下你的算式或想法',
  // 口吻模式
  // 互動圖的「問老師」附著列
  '✕', '不附上',
  '換老師', '上課中隨時能換，下一回合生效', ...TUTORS.flatMap((t) => [t.name, t.style, t.line, `下一回合換${t.name}講`]),
  'A', 'B', 'C', '沒聽懂，換個方式講', '詳細一點', '舉個例子', '輸入訊息', '解釋一下', '再簡單一點', '關閉', '教案還沒寫好',
  '老師正在備課…', '老師正在準備…', '老師繼續寫…', '快好了', '老師正在收尾…', '已下課', '連線中斷，重新連線中…', '送出失敗，請再試一次',
  '讀不到現在是哪位老師，請重新整理再看一次', '全部顯示']);
export async function uiTexts(page) {
  return page.evaluate(() => {
    const CONTENT =
      '.wb-board, .wb-figure, .wb-transcript, .wb-echo, .wb-ask-chip span, .wb-choice-text, .wb-panel pre, .wb-space-title, .wb-toc-list';
    const out = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n; (n = walker.nextNode()); ) {
      const el = n.parentElement;
      if (!n.data.trim() || el.closest('script, style') || el.closest(CONTENT)) continue;
      const r = el.getBoundingClientRect();
      const st = getComputedStyle(el);
      if (r.width === 0 || r.height === 0 || st.visibility === 'hidden' || el.closest('[hidden]')) continue;
      out.push(n.data.trim());
    }
    for (const el of document.querySelectorAll('[aria-label], [title], [placeholder]')) {
      if (el.localName === 'iframe') continue; // 互動圖的 title 是老師寫的 caption
      for (const a of ['aria-label', 'title', 'placeholder']) if (el.getAttribute(a)) out.push(el.getAttribute(a));
    }
    return out;
  });
}
export const assertUiTexts = (texts) => {
  for (const t of texts) assert.ok(UI_TEXTS.has(t) || /^\d+%$/.test(t) || /^約 \d+ 秒$/.test(t), `介面文字「${t}」不在固定文字表裡`);
};


/** 鏡頭對齊白板頂端時白板該在的位置：頂部控制列下緣再留 8px（F1）。 */
export const safeTop = (page) =>
  page.evaluate(
    () => Math.max(...['.wb-top-left', '.wb-top-right'].map((s) => document.querySelector(s).getBoundingClientRect().bottom)) + 8,
  );

/** 等板書出現而且逐字寫完。 */
export async function written(page, selector, timeout = 5000) {
  await page.waitForSelector(selector, { timeout });
  await page.waitForFunction((sel) => {
    const el = document.querySelector(sel);
    return el && !el.querySelector('.wb-unrev');
  }, selector, { timeout, polling: 20 });
}

/** 元素在畫面上的方框，和可視區（左右是白板區、上下是頂部控制列與底部面板之間）。 */
export const boxes = (page, id) => page.evaluate((key) => {
  const r = document.querySelector(`.wb-item[data-id="${key}"]`).getBoundingClientRect();
  const top = Math.max(...['.wb-top-left', '.wb-top-right'].map((s) => document.querySelector(s).getBoundingClientRect().bottom));
  const bottom = document.querySelector('.wb-dock').getBoundingClientRect().top;
  const stage = document.querySelector('.wb-viewport').getBoundingClientRect();
  return {
    el: { left: r.left, right: r.right, top: r.top, bottom: r.bottom },
    view: { left: stage.left, right: stage.right, top, bottom },
  };
}, id);
/** 整個落在可視區裡。 */
export const inside = ({ el, view }) =>
  el.left >= view.left - 1 && el.right <= view.right + 1 && el.top >= view.top - 1 && el.bottom <= view.bottom + 1;

/** 第一個符合的元素在畫面上的方框。 */
export const rect = (page, selector) => page.locator(selector).first().evaluate((el) => el.getBoundingClientRect().toJSON());

/** 側欄裡看得到的每一項；側欄收起時是空的。這堂課的模型名稱會變，記成「模型」。 */
export const sideItems = (page) =>
  page
    .locator('.wb-side')
    .evaluate((side) =>
      [...side.querySelectorAll('a, button, b')]
        .filter((el) => el.checkVisibility({ visibilityProperty: true }))
        .map((el) => (el.title === '換這堂課的 AI 模型' ? '模型' : el.textContent)),
    );

/** 題目自成一段：在這回合的板書和圖（above）下面、寬度是板書欄加圖欄、上面有虛線。 */
export async function assertQuestion(page, id, above, label) {
  const q = await rect(page, `[data-id="${id}"]`);
  for (const other of above) {
    const r = await rect(page, `[data-id="${other}"]`);
    assert.ok(q.top >= r.bottom, `${label}：${id} 在 ${other} 下面 ${JSON.stringify({ q, r })}`);
  }
  const cols = await page.locator(`[data-id="${id}"]`).evaluate((el) => {
    const board = el.closest('.wb-space');
    const col = (name) => board.querySelector(`.wb-${name}`).getBoundingClientRect();
    return {
      left: col('main').left,
      right: col('visual').right,
      line: getComputedStyle(el).borderTopStyle,
      thick: parseFloat(getComputedStyle(el).borderTopWidth),
    };
  });
  assert.ok(
    Math.abs(q.left - cols.left) <= 1 && Math.abs(q.right - cols.right) <= 1,
    `${label}：${id} 的寬度是板書欄加圖欄 ${JSON.stringify({ q, cols })}`,
  );
  assert.deepEqual([cols.line, cols.thick >= 1], ['dashed', true], `${label}：${id} 上面有虛線`);
}
