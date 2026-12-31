// 精簡的底部面板與舉手、AI 插圖在白板頁與複習包。
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { choices, say, question, sleep, events, makeHome, newLesson, sendTurn } from '../../helpers.mjs';
import { liveSession, closeBrowser, browser } from '../../browser.mjs';
import { fakeImageService, PNG_BASE64 } from '../../fake-image.mjs';

after(closeBrowser);

const w = (id, html, board = 'ds', title) => ({ do: 'note', id, board, place: 'body', html, ...(title ? { title } : {}) });
const pic = (id = 'overview', caption = '設計系統連到四個地方') => ({ do: 'show', id, as: 'picture', describe: '設計系統在中間，左接設計規範、元件庫，右接產品、團隊', caption,
  board: 'ds' });
async function untilEvent(dir, pred, timeout = 3000) {
  const t0 = Date.now();
  for (;;) {
    const ev = events(dir).find(pred);
    if (ev) return ev;
    if (Date.now() - t0 > timeout) throw new Error('等不到事件');
    await sleep(30);
  }
}

test('T62 選項直向等寬；快速回應收在舉手裡，送出 quick 後收起；quiz 有「不知道」；720×900 面板完整在畫面內', async () => {
  const s = await liveSession({ width: 720, height: 900 });
  try {
    s.turn([question('q', '<p>隨堂小測驗：品牌主色要換成綠色，怎麼做最好？</p><p>A. 每個按鈕改色碼</p><p>B. 只改 Token</p><p>C. 重做元件庫</p>', 'ds', '設計系統'),
      say('請看一下畫面上的三種做法'),
      choices(['把所有按鈕組件裡的代碼硬編碼一個個改成綠色十六進制碼', '只更新 Token 變數的定義值，讓依賴此 Token 的元件自動繼承', '新建一套全新的組件庫，舊的專案保留藍色不變'], 'quiz')]);
    await s.page.waitForSelector('.wb-choice');
    const rects = await s.page.locator('.wb-choice').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON()));
    assert.equal(rects.length, 3);
    assert.ok(rects[0].bottom <= rects[1].top && rects[1].bottom <= rects[2].top, '直向排列');
    assert.ok(rects.every((r) => Math.abs(r.width - rects[0].width) < 1 && Math.abs(r.left - rects[0].left) < 1), '每個寬度相同');
    const dock = await s.page.locator('.wb-dock').evaluate((el) => el.getBoundingClientRect().toJSON());
    assert.ok(dock.left >= 0 && dock.right <= 720 && dock.top >= 0 && dock.bottom <= 900, `面板在畫面內：${JSON.stringify(dock)}`);

    // 快速回應預設看不到，點舉手才出現
    const quick = s.page.getByRole('button', { name: '詳細一點' });
    assert.equal(await quick.isVisible(), false, '快速回應預設看不到');
    await s.page.getByRole('button', { name: '舉手' }).click();
    assert.equal(await quick.isVisible(), true);
    // 「不知道」在 quiz 選項下方
    const dk = await s.page.getByRole('button', { name: '不知道' }).boundingBox();
    assert.ok(dk.y >= rects[2].bottom - 1, '不知道在選項下方');
    await quick.click();
    const ev = await untilEvent(s.dir, (e) => e.type === 'quick');
    assert.equal(ev.text, '詳細一點');
    assert.equal(await quick.isVisible(), false, '送出後收起');

    s.turn([say('換一題'), question('q2', '<p>甲還是乙？</p>', 'ds'), choices(['甲', '乙'], 'quiz')]);
    await s.page.waitForSelector('.wb-choice');
    await s.page.getByRole('button', { name: '不知道' }).click();
    const ev2 = await untilEvent(s.dir, (e) => e.type === 'quick' && e.text === '不知道');
    assert.equal(ev2.name, 'learner_said');
    s.turn([say('不是考題'), choices(['繼續', '換個例子'])]);
    await s.page.waitForSelector('.wb-choice');
    assert.equal(await s.page.getByRole('button', { name: '不知道' }).isVisible(), false, 'next 選項沒有不知道');
  } finally {
    await s.close();
  }
});

/** 選擇題前老師講了一長段話：英文 249 個字母，中文接近一句的上限。 */
const LONG_QUIZ = {
  英文: {
    talk: 'Now think about a sunset. The light has to travel through a much longer stretch of air than at noon. '
      + 'Using what we just said about short and long waves, which of these three explanations fits best? '
      + 'Take your time, there is no rush, and pick any one of the three you like. Ask for a small hint if you ever want one first.',
    stem: 'At sunset the light crosses much more air before it reaches you. '
      + 'What happens to the blue part of the beam, and what color is left?',
    options: ['Blue is scattered away on the way, so mostly red is left', 'Blue is absorbed by the ground, so mostly green is left',
      'Nothing changes, the sun itself turns red'],
  },
  中文: {
    talk: '現在想想夕陽。傍晚的光要走的空氣比中午長得多，用剛才說的短波跟長波想一想，下面這三個說法哪一個最合理？不用急，慢慢選，想先要一點提示的話就按「不知道」，我會換個方式再講一次給你聽，不會直接公布答案。',
    stem: '傍晚的陽光要穿過更厚的空氣才到你眼前。光束裡的藍光會怎樣，最後剩下什麼顏色？',
    options: ['藍光半路就散掉了，剩下的多半是紅光', '藍光被地面吸收，剩下的多半是綠光', '什麼都沒變，是太陽自己變紅'],
  },
};

for (const [language, { talk, stem, options }] of Object.entries(LONG_QUIZ)) {
  /** 照順序播到選項出現、鏡頭停下來，量各塊的位置。 */
  const quizAt = async (width, height, fn) => {
    const s = await liveSession({ width, height });
    try {
      // 直接寫進去：終端機開的課只有中文，英文這麼長的一句會被退回
      s.writeRaw([w('t', '<p>Rayleigh</p>', 'sky', '天空'),
        question('q', `<p>${stem}</p><ol>${options.map((o) => `<li>${o}</li>`).join('')}</ol>`, 'sky'), say(talk),
        choices(options, 'quiz')]);
      await s.page.waitForSelector('.wb-choice');
      await s.page.waitForFunction(() => {
        const spot = JSON.stringify(['.is-question', '.wb-dock'].map((q) => document.querySelector(q).getBoundingClientRect()));
        const now = performance.now();
        if (spot !== window.__spot) Object.assign(window, { __spot: spot, __since: now });
        return now - window.__since > 500;
      });
      const at = await s.page.evaluate(() => {
        const box = (q) => document.querySelector(q).getBoundingClientRect().toJSON();
        return { bar: Math.max(box('.wb-top-left').bottom, box('.wb-top-right').bottom), stem: box('.is-question p'),
          dock: box('.wb-dock'), talk: box('.wb-transcript'), scrolled: document.querySelector('.wb-transcript').scrollTop };
      });
      await fn(s.page, at);
    } finally {
      await s.close();
    }
  };

  test(`${language}長講稿的選擇題，1280×620：白板上的題幹整個露出，不被控制列或面板遮住`, () => quizAt(1280, 620, async (page, at) => {
    assert.ok(at.stem.top >= at.bar && at.stem.bottom <= at.dock.top, JSON.stringify(at));
  }));

  test(`${language}長講稿的選擇題，390×664：面板不高過畫面，講稿從開頭看起，用鍵盤捲得到最後`, () => quizAt(390, 664, async (page, at) => {
    assert.ok(at.dock.top >= at.bar && at.dock.bottom <= 664, JSON.stringify(at));
    assert.ok(at.talk.top >= at.dock.top && at.scrolled === 0, JSON.stringify(at));
    const talkBox = page.locator('.wb-transcript');
    assert.equal(await talkBox.innerText(), talk, '講稿沒有少');
    for (let i = 0; i < 30 && !await talkBox.evaluate((el) => el === document.activeElement); i += 1) await page.keyboard.press('Tab');
    assert.ok(await talkBox.evaluate((el) => el === document.activeElement), '用 Tab 走得到講稿');
    await page.keyboard.press('End');
    await page.waitForFunction(() => {
      const el = document.querySelector('.wb-transcript');
      return el.scrollTop > 0 && el.scrollTop + el.clientHeight >= el.scrollHeight - 1;
    });
  }));

  test(`${language}長講稿的選擇題，1280×800：畫面夠高，樣子照舊、講稿不用捲`, () => quizAt(1280, 800, async (page) => {
    const look = await page.evaluate(() => {
      const el = document.querySelector('.wb-transcript');
      return { font: getComputedStyle(el).fontSize, hidden: el.scrollHeight - el.clientHeight, focusable: el.tabIndex >= 0,
        choice: getComputedStyle(document.querySelector('.wb-choice')).minHeight,
        gap: getComputedStyle(document.querySelector('.wb-choices')).rowGap };
    });
    assert.deepEqual(look, { font: '20px', hidden: 0, focusable: false, choice: '48px', gap: '8px' });
  }));
}

async function illusSession(fakeOpts) {
  const fake = await fakeImageService(fakeOpts);
  const s = await liveSession({ query: '?cps=20&wcps=1000', before: ({ h }) => {
    h.env.WHITEBOARD_TUTOR_IMAGE_ENDPOINT = fake.url;
    h.env.GEMINI_API_KEY = 'test-key';
  } });
  return { s, fake, async close() { await s.close(); await fake.close(); } };
}

test('T63 picture：先顯示「正在為你畫圖…」，圖好了換上；播放不等圖；重新整理後直接顯示', async () => {
  const t = await illusSession({ delay: 1500 });
  const { s } = t;
  try {
    s.turn([w('title', '<h1>設計系統</h1>', 'ds', '設計系統'), pic(), say('後面的講稿照常出現'), choices()]);
    await s.page.waitForSelector('.wb-item[data-id="overview"]');
    assert.equal(await s.page.locator('.wb-item[data-id="overview"] .wb-drawing-badge').innerText(), '正在為你畫圖…');
    await s.page.waitForFunction(() => document.querySelector('.wb-transcript').textContent === '後面的講稿照常出現', null, { timeout: 1200 });
    assert.equal(await s.page.locator('.wb-item[data-id="overview"] img').count(), 0, '講稿出現時圖還沒好');
    await s.page.waitForSelector('.wb-item[data-id="overview"] img', { timeout: 5000 });
    await s.page.waitForFunction(() => document.querySelector('.wb-item[data-id="overview"] img').naturalWidth > 0);
    assert.equal(await s.page.locator('.wb-drawing-badge').count(), 0);
    assert.equal(await s.page.locator('.wb-item[data-id="overview"] figcaption').innerText(), '設計系統連到四個地方');
    await s.page.reload();
    await s.page.waitForSelector('.wb-item[data-id="overview"] img', { timeout: 3000 });
    assert.equal(await s.page.locator('.wb-drawing-badge').count(), 0, '重新整理後直接顯示圖');
  } finally {
    await t.close();
  }
});

test('T63 生圖失敗：顯示 caption 和「插圖沒畫成」', async () => {
  const t = await illusSession({ status: 500 });
  const { s } = t;
  try {
    s.turn([w('title', '<h1>設計系統</h1>', 'ds', '設計系統'), pic(), choices()]);
    await s.page.waitForSelector('.wb-illus-failed', { timeout: 5000 });
    assert.equal(await s.page.locator('.wb-illus-failed').innerText(), '插圖沒畫成');
    assert.equal(await s.page.locator('.wb-item[data-id="overview"] figcaption').innerText(), '設計系統連到四個地方');
    assert.equal(await s.page.locator('.wb-item[data-id="overview"] img').count(), 0);
  } finally {
    await t.close();
  }
});

test('T53 export：ready 的圖用 data URI 內嵌；file:// 開，第一張顯示圖、第二張顯示 caption 和「插圖沒畫成」；不請求 server', async () => {
  const h = makeHome();
  // 送插圖要有 key；這裡不開 server、不生圖，測試值就夠
  h.env.GEMINI_API_KEY = 'test-key';
  const dir = newLesson(h, 'design-system');
  sendTurn(h, dir, [w('title', '<h1>設計系統</h1>', 'ds', '設計系統'), pic('ok', '畫好的圖'), choices()]);
  sendTurn(h, dir, [say('第二張'), pic('bad', '沒畫成的圖'), choices()]);
  // 模擬 server 生圖的結果：一張 ready、一張 failed
  fs.mkdirSync(path.join(dir, 'assets'));
  fs.writeFileSync(path.join(dir, 'assets', 'ok-t1.png'), Buffer.from(PNG_BASE64, 'base64'));
  fs.writeFileSync(path.join(dir, 'assets.json'), JSON.stringify({
    'ok-t1': { id: 'ok', turn: 1, status: 'ready', file: 'ok-t1.png', mimeType: 'image/png' },
    'bad-t2': { id: 'bad', turn: 2, status: 'failed', reason: '生圖服務回 500' },
  }));
  const r = h.run(['export', dir]);
  assert.equal(r.status, 0, r.stderr);
  const file = r.stdout.trim();
  const html = fs.readFileSync(file, 'utf8');
  assert.ok(html.includes(`data:image/png;base64,${PNG_BASE64}`), '內嵌 data URI');
  const context = await (await browser()).newContext({ locale: 'zh-TW', viewport: { width: 1440, height: 900 } });
  const requests = [];
  context.on('request', (req) => requests.push(req.url()));
  try {
    const page = await context.newPage();
    await page.goto(pathToFileURL(file).href + '?cps=1000&wcps=1000');
    await page.getByRole('button', { name: '全部顯示' }).waitFor();
    await page.waitForSelector('.wb-item[data-id="ok"] img', { timeout: 8000 });
    await page.getByRole('button', { name: '全部顯示' }).click();
    await page.waitForFunction(() => document.querySelector('.wb-item[data-id="ok"] img').naturalWidth > 0);
    await page.waitForSelector('.wb-item[data-id="bad"] .wb-illus-failed');
    assert.equal(await page.locator('.wb-item[data-id="bad"] .wb-illus-failed').innerText(), '插圖沒畫成');
    assert.equal(await page.locator('.wb-item[data-id="bad"] figcaption').innerText(), '沒畫成的圖');
    const bad = requests.filter((u) => !u.startsWith('file:') && !u.startsWith('data:'));
    assert.deepEqual(bad, [], '什麼都不請求');
    assert.ok(!requests.some((u) => /\/(api|event|stream|assets)\b/.test(u)), '不請求 server');
  } finally {
    await context.close();
  }
});

// 選項面板已展開、鏡頭也避開之後，插圖才換上讓圖變高，仍不能被面板蓋住
test('T83 選項出現後插圖才換上：這回合的圖和板書底部都在面板上緣之上', async () => {
  const t = await illusSession({ delay: 1500 });
  const { s } = t;
  try {
    const long = '<ol>' + Array.from({ length: 6 }, (_, i) => `<li>第 ${i + 1} 點：先查快取，沒命中再查資料庫</li>`).join('') + '</ol>';
    s.turn([w('title', '<h1>短網址</h1>', 'ds', '短網址'), pic('flow', '讀取流程'), w('body', long), say('考你一題'),
      question('q', '<p>A. 一<br>B. 二<br>C. 三</p>', 'ds'), choices(['A. 一', 'B. 二', 'C. 三'], 'quiz')]);
    await s.page.waitForSelector('.wb-choice');
    await s.page.waitForSelector('.wb-item[data-id="flow"] img', { timeout: 5000 });
    await s.page.waitForFunction(() => document.querySelector('.wb-item[data-id="flow"] img').naturalWidth > 0);
    await sleep(1200);
    const r = await s.page.evaluate(() => {
      const dockTop = document.querySelector('.wb-dock').getBoundingClientRect().top;
      const b = (id) => document.querySelector(`.wb-item[data-id="${id}"]`).getBoundingClientRect().bottom;
      return { dockTop, flow: b('flow'), q: b('q') };
    });
    assert.ok(r.q <= r.dockTop, `最後的板書底部 ${r.q} 被面板（上緣 ${r.dockTop}）蓋住`);
    assert.ok(r.flow <= r.dockTop, `插圖底部 ${r.flow} 被面板（上緣 ${r.dockTop}）蓋住`);
  } finally {
    await t.close();
  }
});

// F11 的實際情境：頁面打開（或重新整理）時這一回合已經送到，整回合直接還原，選項面板一樣不能蓋住這回合的板書
test('T84 重新整理後還原到有選項的回合：這回合的板書底部在面板上緣之上', async () => {
  const s = await liveSession({ query: '?cps=200', width: 1440, height: 900 });
  try {
    const long = '<ol>' + Array.from({ length: 7 }, (_, i) => `<li>第 ${i + 1} 點：先查快取，沒命中再查資料庫</li>`).join('') + '</ol>';
    s.turn([w('title', '<h1>短網址</h1>', 'ds', '短網址'), w('body', long), say('考你一題'), question('q', '<p>A. 一<br>B. 二<br>C. 三</p>', 'ds'),
      choices(['A. 一', 'B. 二', 'C. 三'], 'quiz')]);
    await s.page.waitForSelector('.wb-choice');
    await s.page.reload();
    await s.page.waitForSelector('.wb-choice');
    await sleep(1200);
    const r = await s.page.evaluate(() => ({
      dockTop: document.querySelector('.wb-dock').getBoundingClientRect().top,
      q: document.querySelector('.wb-item[data-id="q"]').getBoundingClientRect().bottom,
    }));
    assert.ok(r.q <= r.dockTop, `還原後最後的板書底部 ${r.q} 被面板（上緣 ${r.dockTop}）蓋住`);
  } finally {
    await s.close();
  }
});
