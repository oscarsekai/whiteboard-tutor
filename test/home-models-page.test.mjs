// 模型選單的畫面，首頁與上課頁：設計 T9–T17、T60、T69。
import assert from 'node:assert/strict';
import { after } from 'node:test';
import { sleep } from './helpers.mjs';
import { attach, closeBrowser, contract, gate, levelSlider, modelButton, modelMenu, modelRow, openSettings, pickModel, sees, sourceTab, until, withHome } from './home-helpers.mjs';

after(closeBrowser);

const ALL = ['claude', 'codex', 'agy'];
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const shows = (page, name) => modelButton(page).filter({ hasText: name }).waitFor();
const focused = (locator) => locator.evaluate((e) => e === document.activeElement);
const gone = (locator) => locator.waitFor({ state: 'detached' });
const search = (page) => modelMenu(page).getByRole('textbox', { name: '搜尋所有模型' });
const rows = (page) => modelMenu(page).locator('[data-row]').evaluateAll((els) => els.map((e) => e.querySelector('span').firstChild.textContent));
/** 首頁現在用的來源、模型、強度。 */
const saved = async (home) => {
  const { sources, defaultId } = (await home.api('GET', '/api/teachers')).json;
  const s = sources.find((x) => x.id === defaultId);
  return [s.id, s.model, s.effort];
};
const lessonModel = async (home, id) => {
  const { sourceId, model, effort } = (await home.lesson(id)).teacher;
  return [sourceId, model, effort];
};
const savedAs = (read, want) => until(async () => (await read()).join() === want.join(), `存成 ${want}`);
/** Claude 的 Big 用這種強度時檢查不過；ok() 之後就過。 */
const failing = (home, model, ...efforts) => {
  let bad = true;
  const effortOf = (args) => (args.includes('--effort') ? args[args.indexOf('--effort') + 1] : '');
  home.teacher.handlers.check = (call) => (bad && call.args.includes(model) && efforts.includes(effortOf(call.args)) && call.prompt.includes('格式測試') ? call.say('不照格式\n') : home.teacher.defaults.check(call));
  return { ok: () => { bad = false; } };
};
/** 換成這個模型與強度再叫它一次，讓「沒通過」留下紀錄。 */
const recordFailure = async (home, lesson, model, effort) => {
  assert.equal((await home.api('PATCH', `/api/lessons/${lesson}`, { teacher: { sourceId: 'claude', model, effort } })).status, 200);
  const running = (await home.lesson(lesson)).status === 'interrupted';
  await home.api('POST', `/api/lessons/${lesson}/events`, running ? { kind: 'retry' } : { kind: 'ask', type: 'chat', text: '繼續' });
  await until(async () => (await home.api('GET', '/api/teachers')).json.sources[0].failed.some((f) => f.model === model && f.effort === effort), '留下紀錄');
  await home.whenStatus(lesson, 'interrupted');
};

contract('設計 T9、T10、T16 按模型名稱在旁邊彈出、後面不變暗；點了就換、選單留著；Esc、點外面收起，焦點回到按鈕；只有設定鈕打開老師設定', () => withHome({ agents: ['claude', 'codex'] }, async (home) => {
  const page = await home.page();
  await shows(page, 'Big');
  await modelButton(page).click();
  const [menu, at] = [await modelMenu(page).boundingBox(), await modelButton(page).boundingBox()];
  const gap = Math.min(Math.abs(menu.y + menu.height - at.y), Math.abs(menu.y - at.y - at.height));
  assert.ok(gap <= 12, `貼著按鈕：${JSON.stringify({ menu, at })}`);
  assert.equal(await page.locator('dialog[open]').count(), 0, '不是蓋住整頁的對話框');
  assert.ok(await focused(search(page)), '可以直接打字');
  await page.keyboard.press('Escape');
  await gone(modelMenu(page));
  assert.ok(await focused(modelButton(page)));
  await modelButton(page).click();
  await page.mouse.click(5, 895);
  await gone(modelMenu(page));
  await until(() => focused(modelButton(page)), '點外面之後焦點回到按鈕');

  await modelButton(page).click();
  await modelRow(page, 'Small').click();
  await shows(page, 'Small');
  assert.ok(await modelMenu(page).isVisible(), '選單還開著');
  assert.equal(await modelRow(page, 'Small').getAttribute('aria-pressed'), 'true');
  await sourceTab(page, /^Antigravity/).click();
  assert.match(await sourceTab(page, /^Antigravity/).innerText(), /沒有安裝/);
  assert.deepEqual(await rows(page), []);
  assert.equal(await page.locator('dialog[open]').count(), 0);
  await savedAs(() => saved(home), ['claude', 'small', '']);
  await page.reload();
  await shows(page, 'Small');
  await openSettings(page);
  await gone(modelMenu(page));
  await page.keyboard.press('Escape');
  const id = await home.start('季風');
  await home.whenStatus(id, 'ready');
  assert.deepEqual(await lessonModel(home, id), ['claude', 'small', '']);
}));

contract('設計 T10 點了模型馬上開課：還沒存好也會等它，新課用剛選的', () => withHome({}, async (home) => {
  const page = await home.page();
  await shows(page, 'Big');
  await page.getByLabel('想學什麼').fill('光');
  await page.route('**/api/teachers/default', async (route) => { await sleep(600); await route.continue(); });
  await pickModel(page, 'Claude Code', 'Small');
  await button(page, '開始上課').click(); // 點外面，選單也跟著收起
  await page.waitForURL(/\/lessons\//);
  assert.deepEqual(await lessonModel(home, decodeURIComponent(new URL(page.url()).pathname.split('/').at(-1))), ['claude', 'small', '']);
}));

contract('設計 T10、T60 點了模型馬上開課、模型卻沒存成：不開課、說明原因，主題還在；再按一次用原本的開', () => withHome({}, async (home) => {
  const page = await home.page();
  await shows(page, 'Big');
  await page.getByLabel('想學什麼').fill('光');
  await page.route('**/api/teachers/default', async (route) => { await sleep(600); await route.abort(); });
  await pickModel(page, 'Claude Code', 'Small');
  await button(page, '開始上課').click();
  await modelMenu(page).getByRole('alert').filter({ hasText: '連不到白板家教' }).waitFor();
  await page.getByRole('alert').filter({ hasText: '剛才選的模型沒有存成，所以還沒開課' }).waitFor();
  assert.deepEqual((await home.api('GET', '/api/lessons')).json.lessons, []);
  assert.equal(await page.getByLabel('想學什麼').inputValue(), '光');
  await shows(page, 'Big');
  await page.keyboard.press('Escape');
  await button(page, '開始上課').click();
  await page.waitForURL(/\/lessons\//);
}));

contract('設計 T11 搜尋：列出各家符合的，沒安裝的不列；Enter 選第一個能選的，跳過測過沒通過的；選字中的 Enter 不算', () => withHome({ agents: ['claude', 'codex'] }, async (home) => {
  const lesson = await home.start('季風');
  await home.whenStatus(lesson, 'ready');
  failing(home, 'plain', '');
  await recordFailure(home, lesson, 'plain', '');
  const page = await home.page();
  await shows(page, 'Big');
  await modelButton(page).click();
  await sourceTab(page, 'Codex').click();
  await modelRow(page, 'Code One').waitFor();
  await search(page).fill('e');
  assert.deepEqual(await rows(page), ['Big', 'Small', 'Plain', '預設模型', 'Code One'], '兩家的都有（家名也算）');
  await search(page).fill('PLAIN');
  assert.deepEqual(await rows(page), ['Plain']);
  assert.ok(await modelRow(page, /^Plain/).isDisabled());
  await search(page).press('Enter');
  await search(page).fill('antigravity');
  await modelMenu(page).getByText('找不到符合的模型').waitFor();
  await search(page).fill('one');
  await search(page).dispatchEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true });
  await shows(page, 'Big');
  await search(page).press('Enter');
  await shows(page, 'Code One');
  await savedAs(() => saved(home), ['codex', 'code-one', '']);
  // 第一個不能選時跳到下一個：搜 la 有 Plain（沒通過）和 Claude Code 的其他模型
  await search(page).fill('pla');
  await search(page).press('Enter');
  await page.waitForTimeout(200);
  assert.deepEqual(await saved(home), ['codex', 'code-one', ''], '只有不能選的就不動');
  await search(page).fill('claude');
  await search(page).press('Enter');
  await savedAs(() => saved(home), ['claude', 'big', '']);
}));

contract('設計 T12 點模型後馬上拉強度：套在剛點的模型上；換到不支援的模型變成不指定；收起選單前拉的也算數', () => withHome({ agents: ALL }, async (home) => {
  const page = await home.page();
  await shows(page, 'Big');
  await modelButton(page).click();
  await sourceTab(page, 'Codex').click();
  await modelRow(page, 'Code One').click();
  await levelSlider(page).fill('2');
  await shows(page, /Code One\s*高/);
  await savedAs(() => saved(home), ['codex', 'code-one', 'high']);
  await pickModel(page, 'Claude Code', 'Big');
  await savedAs(() => saved(home), ['claude', 'big', 'high']); // 支援的照原本的強度
  await modelRow(page, 'Small').click();
  await savedAs(() => saved(home), ['claude', 'small', '']);
  await until(async () => await levelSlider(page).inputValue() === '0', '拉桿回到第一格');
  assert.equal(await levelSlider(page).getAttribute('aria-valuetext'), '不指定');
  await levelSlider(page).fill('1');
  await page.keyboard.press('Escape');
  await savedAs(() => saved(home), ['claude', 'small', 'low']);
  await modelButton(page).click();
  await modelRow(page, 'Plain').click();
  await savedAs(() => saved(home), ['claude', 'plain', '']);
  await gone(levelSlider(page)); // 沒有強度可以選就沒有拉桿
}));

contract('設計 T14 清單問不到：仍列出預設模型和現在用的，並說明；沒有拉桿、強度沿用；照常開課；下次打開再問', () => withHome({}, async (home) => {
  await home.api('PUT', '/api/teachers/claude', { model: 'mine', effort: 'high' });
  home.teacher.handlers.models = (call) => call.print('看不懂的東西\n');
  const page = await home.page();
  await shows(page, 'mine');
  await modelButton(page).click();
  await modelMenu(page).getByText('讀不到 Claude Code 的模型清單').waitFor();
  assert.deepEqual(await rows(page), ['預設模型', 'mine']);
  assert.equal(await levelSlider(page).count(), 0);
  await modelRow(page, '預設模型').click();
  await savedAs(() => saved(home), ['claude', '', 'high']);
  await page.keyboard.press('Escape');
  await page.getByLabel('想學什麼').fill('光');
  await button(page, '開始上課').click();
  await page.waitForURL(/\/lessons\//);
  // 同一頁收起再打開就再問一次；上課頁也一樣。看到的說明是上次留下的，要等這次也問完才收起
  await Promise.all([page.waitForResponse((r) => r.url().endsWith('/models')), modelButton(page).click()]);
  await modelMenu(page).getByText('讀不到 Claude Code 的模型清單').waitFor();
  await page.keyboard.press('Escape');
  await gone(modelMenu(page));
  delete home.teacher.handlers.models;
  await modelButton(page).click();
  await modelRow(page, 'Small').waitFor();
  const again = await home.page();
  await modelButton(again).click();
  await modelRow(again, 'Small').waitFor();
}));

contract('設計 T15 換成沒測過的模型後開課：備課畫面先出現「檢查老師」；沒過就停下、說明原因', () => {
  const hold = gate();
  return withHome({}, async (home) => {
    home.teacher.handlers.check = async (call) => { await hold.wait(); call.say('不照格式\n'); };
    const page = await home.page();
    await shows(page, 'Big');
    await pickModel(page, 'Claude Code', 'Small');
    assert.equal(home.teacher.of('check').length, 0, '不當場測');
    await page.keyboard.press('Escape');
    await page.getByLabel('想學什麼').fill('光');
    await button(page, '開始上課').click();
    await page.locator('li[aria-current="step"]', { hasText: '檢查老師' }).waitFor();
    hold.open();
    await page.getByRole('heading', { name: '這堂課沒準備好' }).waitFor();
    await page.getByRole('alert').filter({ hasText: '檢查老師時沒有通過' }).waitFor();
    await page.getByText('沒通過「寫得出白板的格式」').waitFor();
  });
});

/** 打開一堂寫好第一回合的課，播到可以作答。 */
async function inClass(home, topic = '季風', more) {
  const id = await home.start(topic, more);
  await home.whenStatus(id, 'ready');
  const page = await home.page(`/lessons/${id}`);
  await button(page, '繼續上課').click();
  await page.locator('.wb-choice').first().waitFor();
  return { id, page };
}

contract('設計 T13、T69 上課中連點三個模型：存下來的是最後一個，只有這堂課變；沒過就中斷並寫原因，換回去可以重試；下課後換的用在再繼續上', () => withHome({ agents: ['claude', 'codex'] }, async (home) => {
  const other = await home.start('別的課');
  const { id, page } = await inClass(home);
  await shows(page, 'Big');
  await modelButton(page).click();
  await modelRow(page, 'Plain').waitFor();
  // 三次都在第一次存好之前點完
  const slow = gate();
  await page.route(`**/api/lessons/${encodeURIComponent(id)}`, async (route) => { if (route.request().method() === 'PATCH') await slow.wait(); await route.continue(); });
  for (const name of ['Small', 'Plain', 'Big']) {
    await modelRow(page, name).click();
    await shows(page, name);
  }
  await modelRow(page, 'Small').click();
  slow.open();
  await savedAs(() => lessonModel(home, id), ['claude', 'small', '']);
  await page.waitForTimeout(500);
  assert.deepEqual(await lessonModel(home, id), ['claude', 'small', '']);
  await shows(page, 'Small');
  assert.equal(await modelMenu(page).getByRole('alert').count(), 0);
  assert.deepEqual([await lessonModel(home, other), await saved(home)], [['claude', '', ''], ['claude', '', '']]);

  failing(home, 'plain', '');
  await modelRow(page, 'Plain').click();
  await page.keyboard.press('Escape');
  await page.locator('.wb-choice').first().click();
  const dock = page.locator('.wb-dock');
  await dock.getByRole('alert').filter({ hasText: '檢查老師時沒有通過' }).waitFor();
  assert.equal((await home.lesson(id)).status, 'interrupted');
  await pickModel(page, 'Claude Code', 'Small');
  await page.keyboard.press('Escape');
  await dock.getByText('老師換好了').waitFor();
  await button(dock, '再試一次').click();
  await page.locator('[data-id="t3"], [data-id="t2"]').first().waitFor();
  await home.whenStatus(id, 'ready');

  await button(page, '結束課程').click();
  await button(page, '再繼續上').waitFor();
  await pickModel(page, 'Codex', 'Code One');
  await savedAs(() => lessonModel(home, id), ['codex', 'code-one', '']);
  await page.keyboard.press('Escape');
  await button(page, '再繼續上').click();
  await page.getByPlaceholder('輸入訊息').fill('冬天呢？');
  await page.getByPlaceholder('輸入訊息').press('Enter');
  await until(() => home.teacher.of('turn').at(-1).agent === 'codex', '由新的寫');
}));

contract('設計 T17 換成讀不到這堂教材的模型：選單收起、先說哪幾份讀不到，按鈕仍是原本的；不換、Esc、點外面都維持；確認才換', () => withHome({ agents: ['claude', 'agy'] }, async (home) => {
  sees(home, ['claude']);
  const { id, page } = await inClass(home, '光', { materialIds: [attach(home, { kind: 'images', name: '圖.png' }), attach(home, { kind: 'url', name: 'https://example.com/a', url: 'https://example.com/a' })] });
  const asks = page.getByRole('dialog', { name: '它讀不到這些教材' });
  for (const leave of [() => button(asks, '不換').click(), () => page.keyboard.press('Escape'), () => page.mouse.click(5, 895)]) {
    await shows(page, 'Big');
    await pickModel(page, 'Antigravity', 'Solo');
    await asks.waitFor();
    assert.equal(await modelMenu(page).count(), 0);
    assert.match(await asks.innerText(), /圖\.png（看不懂圖）[\s\S]*example\.com\/a（打不開網頁）/);
    await shows(page, 'Big');
    await leave();
    await gone(asks);
    assert.equal(await modelMenu(page).count(), 0);
    assert.deepEqual(await lessonModel(home, id), ['claude', '', '']);
  }
  await pickModel(page, 'Antigravity', 'Solo');
  await button(asks, '還是要換').click();
  await shows(page, 'Solo');
  await savedAs(() => lessonModel(home, id), ['agy', 'solo', '']);
}));

contract('設計 T60 沒通過只擋那一格強度：拉桿跳過它、寫出原因；每一格都沒過整個模型不能選；老師設定重測通過後可以選', () => withHome({}, async (home) => {
  const lesson = await home.start('季風');
  await home.whenStatus(lesson, 'ready');
  const check = failing(home, 'big', 'medium');
  await recordFailure(home, lesson, 'big', 'medium');
  await home.api('PUT', '/api/teachers/claude', { model: 'big', effort: 'low' });
  const page = await home.page();
  await shows(page, /Big\s*低/);
  await modelButton(page).click();
  await modelMenu(page).getByText('「中」不能選：沒通過「寫得出白板的格式」', { exact: true }).waitFor();
  await levelSlider(page).fill('2');
  assert.equal(await levelSlider(page).inputValue(), '1', '拉不過去');
  await levelSlider(page).press('ArrowRight');
  await savedAs(() => saved(home), ['claude', 'big', 'high']);

  failing(home, 'plain', '');
  await recordFailure(home, lesson, 'plain', '');
  await page.reload();
  await modelButton(page).click();
  const plain = modelRow(page, /^Plain/);
  await plain.waitFor();
  assert.ok(await plain.isDisabled());
  assert.match(await plain.innerText(), /測試沒通過：沒通過「寫得出白板的格式」$/);
  await page.keyboard.press('Escape');

  check.ok();
  delete home.teacher.handlers.check;
  const settings = await openSettings(page);
  await settings.getByLabel('模型').fill('plain');
  await settings.getByLabel('思考強度').selectOption('');
  await button(settings, '測試').click();
  await settings.getByText('測試通過').first().waitFor();
  await page.keyboard.press('Escape');
  await shows(page, 'Plain');
  await modelButton(page).click();
  await modelRow(page, 'Big').click();
  await savedAs(() => saved(home), ['claude', 'big', '']);
  await modelRow(page, 'Plain').click();
  await savedAs(() => saved(home), ['claude', 'plain', '']);
}));

contract('設計 T60 存檔失敗：按鈕變回上一次存成的並說明，選單收起了也會打開來說；首頁與上課頁都一樣', () => withHome({}, async (home) => {
  const { id, page: lesson } = await inClass(home);
  const page = await home.page();
  for (const [p, target] of [[page, '**/api/teachers/default'], [lesson, `**/api/lessons/${encodeURIComponent(id)}`]]) {
    await shows(p, 'Big');
    await pickModel(p, 'Claude Code', 'Small');
    await until(async () => (await (p === page ? saved(home) : lessonModel(home, id)))[1] === 'small', '先存成一次');
    const hold = gate();
    await p.route(target, async (route) => {
      if (route.request().method() === 'GET') return route.continue();
      await hold.wait();
      await route.abort();
    });
    await modelRow(p, 'Plain').click();
    await shows(p, 'Plain');
    await p.keyboard.press('Escape');
    await gone(modelMenu(p));
    hold.open();
    await modelMenu(p).getByRole('alert').filter({ hasText: '連不到白板家教' }).waitFor();
    await shows(p, 'Small');
    await p.unrouteAll();
    await modelRow(p, 'Plain').click();
    await until(async () => (await (p === page ? saved(home) : lessonModel(home, id)))[1] === 'plain', '再點一次就好');
    await gone(modelMenu(p).getByRole('alert'));
  }
}));

contract('設計 T60 換到另一家時沒存成：原本那一家照用，另一家的模型也沒有被改掉；再點一次兩樣一起存', () => withHome({ agents: ['claude', 'codex'] }, async (home) => {
  const page = await home.page();
  await shows(page, 'Big');
  await page.route('**/api/teachers/default', (route) => route.abort());
  await pickModel(page, 'Codex', 'Code One');
  await modelMenu(page).getByRole('alert').filter({ hasText: '連不到白板家教' }).waitFor();
  await shows(page, 'Big');
  assert.deepEqual(await saved(home), ['claude', '', '']);
  const codex = async () => (await home.api('GET', '/api/teachers')).json.sources.find((s) => s.id === 'codex').model;
  assert.equal(await codex(), '');
  await page.unrouteAll();
  await sourceTab(page, 'Codex').click();
  await modelRow(page, 'Code One').click();
  await savedAs(() => saved(home), ['codex', 'code-one', '']);
}));

contract('換模型還在存，就在老師設定按了別家的「用這個」：等前一個存好，最後用的是後按的那一家', () => withHome({ agents: ['claude', 'codex'] }, async (home) => {
  const page = await home.page();
  await shows(page, 'Big');
  const hold = gate();
  await page.route('**/api/teachers/default', async (route) => { await hold.wait(); await route.continue(); }, { times: 1 });
  await pickModel(page, 'Codex', 'Code One');
  await shows(page, 'Code One');
  await page.keyboard.press('Escape');
  const settings = await openSettings(page);
  await button(settings, '用這個').click();
  await sleep(500);
  hold.open();
  await gone(settings);
  await shows(page, 'Big');
  assert.deepEqual(await saved(home), ['claude', '', '']);
}));

contract('老師設定的測試還沒做完，就從選單換成別家：測完不會蓋掉後來選的', () => withHome({ agents: ['claude', 'codex'] }, async (home) => {
  const testing = gate();
  home.teacher.handlers.check = async (call) => {
    await testing.wait();
    return home.teacher.defaults.check(call);
  };
  const page = await home.page();
  await shows(page, 'Big');
  await button(await openSettings(page), '用這個').click();
  await until(() => home.teacher.of('check').length, '開始測了');
  await page.keyboard.press('Escape');
  await pickModel(page, 'Codex', 'Code One');
  await savedAs(() => saved(home), ['codex', 'code-one', '']);
  testing.open();
  await until(async () => (await home.api('GET', '/api/teachers')).json.sources.find((s) => s.id === 'claude').check?.ok, '測完了');
  await sleep(500); // 測完之後才會動到預設，等一下再看
  assert.deepEqual(await saved(home), ['codex', 'code-one', '']);
  await shows(page, 'Code One');
}));

contract('設計 T60 沒選過模型就檢查沒過：預設的那一項標出原因；空模型配某個強度沒過時，拉桿那一格也擋', () => withHome({}, async (home) => {
  home.teacher.handlers.check = (call) => (call.prompt.includes('格式測試') ? call.say('不照格式\n') : home.teacher.defaults.check(call));
  const lesson = await home.start('季風');
  await home.whenStatus(lesson, 'not_ready');
  const page = await home.page();
  await modelButton(page).click();
  const big = modelRow(page, /^Big/);
  await big.getByText('測試沒通過：沒通過「寫得出白板的格式」').waitFor();
  assert.equal(await big.getAttribute('aria-pressed'), 'true');

  assert.equal((await home.api('PATCH', `/api/lessons/${lesson}`, { teacher: { sourceId: 'claude', model: '', effort: 'high' } })).status, 200);
  await home.api('POST', `/api/lessons/${lesson}/events`, { kind: 'retry' });
  await until(async () => (await home.api('GET', '/api/teachers')).json.sources[0].failed.some((f) => f.model === '' && f.effort === 'high'), '留下紀錄');
  await page.reload();
  await modelButton(page).click();
  await modelMenu(page).getByText('「高」不能選：沒通過「寫得出白板的格式」', { exact: true }).waitFor();
  await levelSlider(page).fill('3');
  assert.equal(await levelSlider(page).inputValue(), '0', '拉不過去');
}));

contract('上課頁側欄裡打開模型選單：1280、900、390 寬都整個看得到、按得到；手機收起側欄後焦點不會掉', () => withHome({ agents: ALL }, async (home) => {
  const id = await home.start('季風');
  await home.whenStatus(id, 'ready');
  for (const [width, height] of [[1280, 800], [900, 800], [390, 844]]) {
    const page = await home.page(`/lessons/${id}`, { width, height });
    await button(page, '繼續上課').click();
    await page.locator('.wb-choice').first().waitFor();
    if (width <= 640) await page.getByRole('button', { name: /^打開側欄/ }).click();
    await modelButton(page).click();
    await modelRow(page, 'Small').waitFor();
    const bad = await modelMenu(page).evaluate((menu) => [menu, ...menu.querySelectorAll('button, input')].filter((e) => {
      const r = e.getBoundingClientRect();
      const inScreen = r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
      const seen = [[r.left + 3, r.top + r.height / 2], [r.right - 3, r.top + r.height / 2], [r.left + r.width / 2, r.top + r.height / 2]].every(([x, y]) => menu.contains(document.elementFromPoint(x, y)));
      return !inScreen || !seen;
    }).map((e) => e.outerHTML.slice(0, 90)));
    assert.deepEqual(bad, [], `${width} 寬`);
    await modelRow(page, 'Small').click();
    await shows(page, 'Small');
    await page.keyboard.press('Escape');
    await gone(modelMenu(page));
    assert.ok(await focused(modelButton(page)), `${width} 寬：焦點回到按鈕`);
    await home.api('PATCH', `/api/lessons/${id}`, { teacher: { sourceId: 'claude', model: '', effort: '' } });
  }
}));
