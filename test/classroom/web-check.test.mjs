// 查證標示與上課頁上方那一排：T89–T91。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { after, test } from 'node:test';
import { choices, gate, plan, say, until, VALID_BLUEPRINT, write } from '../helpers.mjs';
import { addModel } from '../fake-model.mjs';
import { closeBrowser, withHome, withModel } from '../home-helpers.mjs';
import { plainTurn } from '../fake-teacher.mjs';

after(closeBrowser);

const NONE = '這堂課沒有上網查證';
const PARTIAL = '部分內容沒有上網查證';
const button = (page, name) => page.getByRole('button', { name });
const post = (home, id, event) => home.api('POST', `/api/lessons/${id}/events`, event);
const useSource = (home, id, sourceId) => home.api('PATCH', `/api/lessons/${id}`, { teacher: { sourceId } });
/** 教案的來源換成這幾個。 */
const planWith = (...sources) => plan({ 查證來源: sources.join('\n') });

/** Claude Code 的事件紀錄：搜尋回傳 found、打開 opened。 */
function browse(call, { found = [], opened = [] }) {
  const use = (id, name, input) => call.event({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name, input }] } });
  const result = (id, content) => call.event({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content }] } });
  use('s', 'WebSearch', { query: '查資料' });
  result('s', `Links: ${JSON.stringify(found.map((url) => ({ title: '一頁', url })))}`);
  opened.forEach((url, i) => {
    use(`o${i}`, 'WebFetch', { url });
    result(`o${i}`, '內容');
  });
}
const checked = (sources, web) => ({ plan: (call) => { browse(call, web); call.say(planWith(...sources)); } });

/** 打開課程頁、重新整理、從頭重播、下載的複習包，各檢查一次。 */
async function everywhere(home, id, look) {
  await home.api('PUT', `/api/lessons/${id}/seen`, { seen: (await home.lesson(id)).total }); // 沒看過的打開時是空白板
  const page = await home.page(`/lessons/${id}`);
  await page.locator('.wb-item').first().waitFor();
  await look(page, '白板頁');
  await page.reload();
  await page.locator('.wb-item').first().waitFor();
  await look(page, '重新整理後');
  await button(page, '從頭重播').click();
  await button(page, '結束重播').waitFor();
  await look(page, '從頭重播');
  await post(home, id, { kind: 'end' });
  await home.whenStatus(id, 'done');
  const res = await home.api('GET', `/api/lessons/${id}/review`);
  const file = path.join(home.h.home, 'downloaded.html');
  fs.writeFileSync(file, res.text);
  const review = await page.context().newPage();
  await review.goto(`${pathToFileURL(file).href}?cps=1000&wcps=1000`);
  await review.locator('.wb-item').first().waitFor();
  await look(review, '複習包');
}
const shows = (text) => async (page, where) => {
  await page.getByText(text, { exact: true }).waitFor().catch(() => assert.fail(`${where}：沒有「${text}」`));
  assert.equal(await page.getByText(text === NONE ? PARTIAL : NONE).count(), 0, where);
};

test('T89 上網紀錄裡有教案列的網址：沒有警告，來源清單只列對得上的', () => withHome({
  teacher: checked(
    ['https://redis.io/docs/', 'https://made-up.example/never', 'https://zh.wikipedia.org/wiki/彩虹，中文條目',
      'https://en.wikipedia.org/wiki/Set_(mathematics)', '/tmp/notes.pdf'],
    { found: ['http://www.redis.io/docs', 'https://zh.wikipedia.org/wiki/%E5%BD%A9%E8%99%B9?utm_source=x'],
      opened: ['https://en.wikipedia.org/wiki/Set_(mathematics)#History'] },
  ),
}, async (home) => {
  const id = await home.start('Redis');
  const l = await home.whenStatus(id, 'ready');
  const sources = ['https://redis.io/docs/', 'https://zh.wikipedia.org/wiki/彩虹', 'https://en.wikipedia.org/wiki/Set_(mathematics)'];
  assert.deepEqual([l.verified, l.webSources], ['verified', sources]);
  await everywhere(home, id, async (page, where) => {
    await button(page, '查證來源 3').click();
    const links = page.locator('.wb-check-list a');
    await links.first().waitFor();
    assert.deepEqual((await links.evaluateAll((els) => els.map((a) => a.href))).map(decodeURI), sources, where);
    assert.equal(await page.getByText('沒有上網查證').count(), 0, where);
  });
}));

test('T89 寫法不同的同一頁認得出來；不同頁不會當成同一頁；只看「查證來源」列的，寫著打不開的不算', () => withHome({
  teacher: { plan(call) {
    browse(call, { found: [
      'https://redis.io/docs/', 'https://redis.io/search?q=a%20b&utm_source=openai', 'https://redis.io/list?flag',
      'https://video.example/watch?v=abcDEF', 'https://app.example/#/one', 'https://closed.example/',
    ] });
    call.say(planWith(
      'https://redis.io/docs/——官方文件', 'https://REDIS.io/docs', 'https://redis.io/search?q=a%20b', 'https://redis.io/list?flag…',
      'https://video.example/watch?v=ABCdef', 'https://app.example/#/two')
      .replace('- 資料在記憶體', '- 資料在記憶體\n- 打不開：https://closed.example/'));
  } },
}, async (home) => {
  const id = await home.start('Redis');
  assert.deepEqual((await home.whenStatus(id, 'ready')).webSources,
    ['https://redis.io/docs/', 'https://redis.io/search?q=a%20b', 'https://redis.io/list?flag']);
}));

const NOT_CHECKED = {
  '教案沒有網址': checked(['未上網查證'], { found: ['https://redis.io/docs/'] }),
  '列的網址都沒出現在上網紀錄': checked(['https://redis.io/docs/'], { found: ['https://redis.io/blog/'], opened: ['https://example.com/'] }),
  '沒有上網紀錄': {},
};
for (const [why, teacher] of Object.entries(NOT_CHECKED)) {
  test(`T90 ${why}：白板頁、重新整理後、複習包都顯示沒有上網查證`, () => withHome({ teacher }, async (home) => {
    const id = await home.start('Redis');
    assert.deepEqual((await home.whenStatus(id, 'ready')).webSources, []);
    await everywhere(home, id, shows(NONE));
  }));
}

test('T90 Antigravity 的搜尋紀錄只有搜尋字、沒有網址：對不上，顯示沒有上網查證', () => withHome({
  agents: ['agy'],
  teacher: { plan(call) { // 1.6.2 真的紀錄長這樣
    call.event({ event: 'step_update',
      step_update: { step_index: 2, state: 'DONE', step_type: 'tool', tool_name: 'search_web', duration_seconds: 4.5,
        tool_info: { name: 'search_web', parameters: { query: 'Redis 為什麼快' } } } });
    call.say(VALID_BLUEPRINT);
  } },
}, async (home) => {
  const id = await home.start('Redis');
  const l = await home.whenStatus(id, 'ready');
  assert.deepEqual([l.verified, l.webSources], ['none', []]);
}));

test('T90 用不能查的來源：都顯示沒有上網查證；換成能查的來源接著上也不變', () => withModel({}, async (home, service) => {
  const model = await addModel(home, service);
  await home.api('PUT', '/api/teachers/default', { id: model.id });
  const id = await home.start('Redis');
  await home.whenStatus(id, 'ready');
  await useSource(home, id, 'claude');
  await post(home, id, { kind: 'answer', turn: 1, optionIndex: 0 });
  await until(async () => (await home.lesson(id)).turns === 2, '第 2 回合');
  await home.whenStatus(id, 'ready');
  await everywhere(home, id, shows(NONE));
}));

test('T90 網頁備課失敗、改在終端機寫教案：沒有這堂課的上網紀錄，不顯示標示', () => withHome({ teacher: { plan: (call) => call.say('不會寫') } }, async (home) => {
  const id = await home.start('Redis');
  await home.whenStatus(id, 'not_ready');
  assert.equal(home.h.run(['plan', home.lessonDir(id), '-'], { input: VALID_BLUEPRINT }).status, 0);
  await post(home, id, { kind: 'retry' });
  assert.equal((await home.whenStatus(id, 'ready')).verified, null);
  await everywhere(home, id, async (page, where) => assert.equal(await page.locator('.wb-check > *').count(), 0, where));
}));

test('T91 換成不能查的來源、沒寫就換回來：標示不變；寫過一回合再換回來：一直是部分沒有查證', () =>
  withModel({ teacher: checked(['https://redis.io/docs/'], { found: ['https://redis.io/docs/'] }) }, async (home, service) => {
  const model = await addModel(home, service);
  const id = await home.start('Redis');
  await home.whenStatus(id, 'ready');
  const page = await home.page(`/lessons/${id}`);
  await button(page, '查證來源 1').waitFor();
  const turn = async (n, sourceId) => {
    await useSource(home, id, sourceId);
    await post(home, id, { kind: 'answer', turn: n - 1, optionIndex: 0 });
    await until(async () => (await home.lesson(id)).turns === n, `第 ${n} 回合`);
    return (await home.whenStatus(id, 'ready')).verified;
  };
  await useSource(home, id, model.id);
  assert.equal(await turn(2, 'claude'), 'verified');
  assert.equal(await page.getByText('沒有上網查證').count(), 0);
  assert.equal(await turn(3, model.id), 'partial');
  await page.getByText(PARTIAL, { exact: true }).waitFor(); // 開著的頁面自己換
  assert.equal(await turn(4, 'claude'), 'partial');
  await everywhere(home, id, async (p, where) => {
    await shows(PARTIAL)(p, where);
    await p.getByRole('button', { name: PARTIAL, exact: true }).click();
    assert.equal(await p.locator('.wb-check-list a').count(), 1, `${where}：查過的來源還看得到`);
  });
}));

const PHONE_MAX_WIDTH = 640; // 這個寬度以下，側欄從收起開始
/** 上方每個看得到的東西的位置，與白板標題的位置。 */
const layout = (page) => page.evaluate(() => {
  const box = (el) => { const { left, right, top, bottom } = el.getBoundingClientRect();
    return { left, right, top, bottom, name: el.textContent }; };
  const bars = [...document.querySelectorAll('.wb-side-btn, .wb-top-left :is(a, button), .wb-top-right > *')].filter((el) => el.offsetWidth)
    .map(box);
  return { bars, title: box(document.querySelector('.wb-space-title')), width: innerWidth };
});
function assertClear({ bars, title, width }, where) {
  for (const b of bars) {
    assert.ok(b.left >= 0 && b.right <= width + 0.5, `${where}：「${b.name}」超出畫面`);
    assert.ok(b.bottom <= title.top + 0.5, `${where}：「${b.name}」蓋到白板標題（${b.bottom} > ${title.top}）`);
    for (const o of bars) if (o !== b && !o.name.includes(b.name) && !b.name.includes(o.name)) assert.ok(b.right <= o.left + 0.5
      || o.right <= b.left + 0.5 || b.bottom <= o.top + 0.5 || o.bottom <= b.top + 0.5, `${where}：「${b.name}」和「${o.name}」疊在一起`);
  }
}

test('T93 上課頁上方的按鈕在任何寬度都不蓋住白板標題，也不互相疊到；按鈕後來才多出來也一樣', async () => {
  const hold = gate();
  await withHome(
    { teacher: { async turn(call) { call.commands(plainTurn(1).slice(0, 2)); await hold.wait(); call.commands(plainTurn(1).slice(2)); } } },
      async (home) => {
    const id = await home.start('季風');
    const page = await home.page(`/lessons/${id}`, { width: 880, height: 1000 });
    await page.locator('.wb-item').first().waitFor();
    await page.waitForTimeout(1200); // 鏡頭移完
    assertClear(await layout(page), '還在寫');
    hold.open();
    await button(page, '從頭重播').waitFor();
    await page.waitForTimeout(1200);
    assertClear(await layout(page), '多了從頭重播');
    for (let width = 360; width <= 1500; width += 30) {
      await page.setViewportSize({ width, height: 1000 });
      await page.waitForTimeout(60);
      assertClear(await layout(page), `寬 ${width}`);
    }
    for (const width of [390, 760, 900, 1010, 1300]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.reload();
      await (width > PHONE_MAX_WIDTH ? button(page, '從頭重播') : button(page, '打開側欄')).waitFor();
      await page.locator('.wb-item').first().waitFor();
      await page.waitForTimeout(300);
      assertClear(await layout(page), `寬 ${width} 重新打開`);
    }
  });
});

test('T93 板書比較長時縮窄視窗，按鈕也不蓋住標題；學習者自己稍微捲過也一樣', () => withHome({
  teacher: { turn: (call) =>
    call.commands([say('看'), write('long', Array.from({ length: 10 }, (_, i) => `<p>第 ${i} 行</p>`).join(''), 'board', '白板'), choices()]) },
}, async (home) => {
  const id = await home.start('季風');
  await home.whenStatus(id, 'ready');
  await home.api('PUT', `/api/lessons/${id}/seen`, { seen: 3 });
  await Promise.all([0, 6].map(async (scrolled) => {
    const page = await home.page(`/lessons/${id}`, { width: 1500, height: 800 });
    await button(page, '從頭重播').waitFor();
    await page.waitForTimeout(300);
    await page.mouse.move(100, 500);
    if (scrolled) await page.mouse.wheel(0, scrolled);
    assertClear(await layout(page), `捲 ${scrolled}，開始`);
    for (const width of [1010, 880, 760, 600, 390, 1200, 760]) {
      await page.setViewportSize({ width, height: 800 });
      await page.waitForTimeout(1100); // 可能有移動動畫
      assertClear(await layout(page), `捲 ${scrolled}，寬 ${width}`);
    }
  }));
}));
