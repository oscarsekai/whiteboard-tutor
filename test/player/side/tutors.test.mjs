// 口吻模式：五位老師，白板頁左下角隨時換，下一回合生效；新課沿用上次選的。
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { makeHome, newLesson, events, choices, write, say, sleep, skillDir, gate, until } from '../../helpers.mjs';
import { startServer, openStream, postEvent, request } from '../../server-helpers.mjs';
import { liveSession, closeBrowser, assertUiTexts, still, uiTexts } from '../../browser.mjs';
import { TUTORS, DEFAULT_TUTOR } from '../../../shared/rules.ts';

after(closeBrowser);

const lesson = (dir) => JSON.parse(fs.readFileSync(path.join(dir, 'lesson.json'), 'utf8'));
const postTutor = (url, body) => request(new URL('tutor', url), { method: 'POST', body });
const lines = (r) => r.stdout.trim().split('\n').map((l) => JSON.parse(l));

test('T101 new：預設文老師；--tutor 指定；下一堂沿用上次選的；不認得的老師拒收；偏好檔壞掉時用預設', () => {
  const h = makeHome();
  assert.equal(DEFAULT_TUTOR, 'steady');
  assert.deepEqual(TUTORS.map((t) => t.style), ['沉穩嚴謹', '愛講八卦', '找線索', '講備料和火候', '拆開來看']);
  const make = (...args) => h.run(['new', '--title', '課', ...args]);
  assert.equal(lesson(JSON.parse(make().stdout).dir).tutor, 'steady');
  assert.equal(lesson(JSON.parse(make('--tutor', 'gossip').stdout).dir).tutor, 'gossip');
  assert.equal(lesson(JSON.parse(make().stdout).dir).tutor, 'gossip');
  const bad = make('--tutor', 'cat');
  assert.notEqual(bad.status, 0);
  assert.match(bad.stderr, /steady、gossip/);
  fs.writeFileSync(path.join(h.home, 'preferences.json'), '{"tut');
  assert.equal(lesson(JSON.parse(make().stdout).dir).tutor, 'steady');
});

test('T102 tutor 子命令：寫進 lesson.json 與事件、清掉一句話口吻；wait 不因此醒來，跟下一則學習者訊息一起印出', () => {
  const h = makeHome();
  const { dir } = JSON.parse(h.run(['new', '--title', '課', '--tone', '像說書人']).stdout);
  const r = h.run(['tutor', dir, 'chef']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(lesson(dir).tutor, 'chef');
  assert.equal(lesson(dir).tone, null);
  assert.equal(h.run(['wait', dir, '--after', '1', '--timeout', '1']).status, 2, '換老師不叫醒');
  h.run(['say', dir, '繼續']);
  const out = lines(h.run(['wait', dir, '--after', '1', '--timeout', '1']));
  assert.deepEqual(out.map((e) => e.name ?? 'cursor'), ['tutor_changed', 'learner_said', 'cursor']);
  assert.equal(out[0].tutor, 'chef');
  assert.notEqual(h.run(['tutor', dir, 'cat']).status, 0);
  h.run(['end', dir]);
  assert.notEqual(h.run(['tutor', dir, 'fixer']).status, 0, '下課後不能換');
  assert.equal(lesson(dir).tutor, 'chef');
});

test('T102b wait 正在等的時候換老師：之後的學習者訊息一起帶出換老師', async () => {
  const h = makeHome();
  const dir = newLesson(h);
  const child = h.start(['wait', dir, '--after', '1']);
  let stdout = '';
  child.stdout.on('data', (d) => (stdout += d));
  const done = new Promise((r) => child.on('close', r));
  await sleep(300);
  h.run(['tutor', dir, 'fixer']);
  await sleep(400);
  h.run(['say', dir, '繼續']);
  await done;
  assert.deepEqual(lines({ stdout }).map((e) => e.name ?? e.cursor), ['tutor_changed', 'learner_said', 3]);
});

test('T103 POST /tutor：寫入並推給其他白板頁；同一位不重複寫；不合格 400、下課後 409', async () => {
  const h = makeHome();
  const dir = newLesson(h);
  const s = await startServer(h, dir);
  try {
    const st = openStream(s.url);
    await st.until(1);
    assert.equal((await postTutor(s.url, { tutor: 'gossip', clientId: 'c-1' })).status, 200);
    await st.until(2);
    const pushed = st.messages.at(-1);
    assert.equal(pushed.event, 'tutor');
    assert.equal(pushed.data.tutor, 'gossip');
    assert.equal((await request(new URL('lesson', s.url))).json.head.tutor, 'gossip');
    const n = events(dir).length;
    assert.equal((await postTutor(s.url, { tutor: 'gossip' })).status, 200);
    assert.equal(events(dir).length, n);
    assert.equal((await postTutor(s.url, { tutor: 'cat' })).status, 400);
    assert.equal((await postTutor(s.url, null)).status, 400);
    await postEvent(s.url, { name: 'lesson_ended' });
    assert.equal((await postTutor(s.url, { tutor: 'fixer' })).status, 409);
    st.close();
  } finally {
    await s.stop();
  }
});

test('T104 左下角老師按鈕：打開看到五位、目前這位標出來；換了立刻換頭像、不打斷上課；重新整理後還在；下課後收起', async () => {
  const s = await liveSession({ width: 1440 });
  try {
    const btn = s.page.locator('.wb-tutor-btn');
    s.turn([say('選'), write('a', '<p>甲</p>', 'sp', '白板'), choices()]);
    await s.page.waitForSelector('.wb-choice');
    assert.equal(await btn.getAttribute('data-tutor'), 'steady');
    const box = await btn.boundingBox();
    assert.ok(box.x < 280 && box.y + box.height > 840, JSON.stringify(box));
    await btn.click();
    const options = s.page.locator('.wb-tutor-option');
    assert.equal(await options.count(), 5);
    assert.equal(await s.page.locator('.wb-tutor-option.is-on').getAttribute('data-tutor'), 'steady');
    assertUiTexts(await uiTexts(s.page));
    await s.page.locator('.wb-tutor-option[data-tutor="gossip"]').click();
    assert.equal(await options.first().isVisible(), false, '選了就收起');
    assert.equal(await btn.getAttribute('data-tutor'), 'gossip');
    await s.page.waitForFunction(() => /^下一回合換.+講$/.test(document.querySelector('.wb-status').textContent));
    assert.equal(await s.page.locator('.wb-choice').count(), 2, '選項還在');
    await s.page.waitForFunction(async () => (await (await fetch('lesson')).json()).head.tutor === 'gossip');
    await s.page.reload();
    await s.page.waitForSelector('.wb-tutor-btn[data-tutor="gossip"]');
    s.h.run(['tutor', s.dir, 'fixer']);
    await s.page.waitForSelector('.wb-tutor-btn[data-tutor="fixer"]');
    await s.page.locator('.wb-end').click();
    await btn.waitFor({ state: 'hidden' });
    assert.deepEqual(s.errors, []);
  } finally {
    await s.close();
  }
});

test('T104b 換老師送出失敗：頭像換回原本那位並提示；選單與底部面板、跟我來不重疊', async () => {
  const s = await liveSession({ width: 900, height: 700 });
  try {
    s.turn([say('選'), write('a', '<p>甲</p>', 'sp', '白板'), choices()]);
    await s.page.waitForSelector('.wb-choice');
    await s.page.route('**/tutor', (r) => r.abort());
    await s.page.locator('.wb-tutor-btn').click();
    await s.page.locator('.wb-tutor-option[data-tutor="detective"]').click();
    await s.page.waitForFunction(() => document.querySelector('.wb-status').textContent === '送出失敗，請再試一次');
    assert.equal(await s.page.locator('.wb-tutor-btn').getAttribute('data-tutor'), 'steady');
    await s.page.mouse.move(450, 300);
    await s.page.mouse.wheel(0, 3000);
    await s.page.waitForSelector('.wb-follow.is-shown');
    const [a, b, d] = await Promise.all(['.wb-tutor-btn', '.wb-follow', '.wb-dock'].map((q) => s.page.locator(q).boundingBox()));
    assert.ok(b.y + b.height <= a.y, '跟我來在老師按鈕上方');
    assert.ok(a.x + a.width <= d.x, '老師按鈕不壓到底部面板');
  } finally {
    await s.close();
  }
});

/** 等 server 記的是這一位，而且畫面上也是。 */
async function settledOn(s, id) {
  await until(() => lesson(s.dir).tutor === id, `課程記的是 ${id}`);
  await s.page.waitForSelector(`.wb-tutor-btn[data-tutor="${id}"]`);
}
const pick = async (page, id) => {
  await page.locator('.wb-tutor-btn').click();
  await page.locator(`.wb-tutor-option[data-tutor="${id}"]`).click();
};
const waitFlash = (page, text) =>
  page.waitForFunction((t) => document.querySelector('.wb-status').textContent === t, text, { polling: 20 });

test('換老師存成了、回應卻沒收到：畫面照實際存的那位，說下一回合換誰', async () => {
  const s = await liveSession();
  try {
    await s.page.route('**/tutor', async (r) => { await r.fetch(); await r.abort(); });
    await pick(s.page, 'detective');
    await waitFlash(s.page, `下一回合換${TUTORS.find((t) => t.id === 'detective').name}講`);
    await settledOn(s, 'detective');
  } finally {
    await s.close();
  }
});

test('連換兩位，先點的沒存成、後點的存成了：畫面留在後點的那位', async () => {
  const s = await liveSession();
  try {
    const first = gate();
    await s.page.route('**/tutor', async (r) => {
      if (r.request().postDataJSON().tutor !== 'gossip') return r.continue();
      await first.wait();
      return r.abort();
    });
    await pick(s.page, 'gossip');
    await pick(s.page, 'chef');
    await settledOn(s, 'chef');
    const asked = s.page.waitForResponse('**/lesson'); // 失敗的那一次會再問一次現在是哪位
    first.open();
    await (await asked).finished();
    await still(s.page);
    await settledOn(s, 'chef');
  } finally {
    await s.close();
  }
});

test('打開時問的那一次回來得晚：不會把之後換好的老師蓋掉', async () => {
  const s = await liveSession();
  try {
    const late = gate();
    await s.page.route('**/lesson', async (r) => {
      const response = await r.fetch();
      await late.wait();
      await r.fulfill({ response });
    });
    const asking = s.page.waitForRequest('**/lesson');
    await s.page.reload();
    await asking;
    await pick(s.page, 'chef');
    await settledOn(s, 'chef');
    await waitFlash(s.page, `下一回合換${TUTORS.find((t) => t.id === 'chef').name}講`);
    const answered = s.page.waitForResponse('**/lesson');
    late.open();
    await (await answered).finished();
    await still(s.page);
    await settledOn(s, 'chef');
  } finally {
    await s.close();
  }
});

test('打開時讀不到現在是哪位老師：畫面說明，不安靜地顯示可能不對的那位', async () => {
  const s = await liveSession();
  try {
    await s.page.route('**/lesson', (r) => r.abort());
    await s.page.reload();
    await waitFlash(s.page, '讀不到現在是哪位老師，請重新整理再看一次');
    assertUiTexts(await uiTexts(s.page));
  } finally {
    await s.close();
  }
});

test('T105 SKILL.md 與 references/tutors.md 寫出五種口吻怎麼講、只影響講法', () => {
  const md = fs.readFileSync(path.join(skillDir, 'SKILL.md'), 'utf8');
  const ref = fs.readFileSync(path.join(skillDir, 'references', 'tutors.md'), 'utf8');
  for (const t of TUTORS) {
    assert.ok(ref.includes(`\`${t.id}\``) && ref.includes(t.style), `tutors.md：${t.id}`);
  }
  assert.match(ref, /不能變的[^\n]*事實、數字、考題/);
  assert.match(md, /references\/tutors\.md/);
  assert.match(md, /`tutor_changed`/);
  assert.match(md, /whiteboard\.mjs tutor\b/);
  assert.match(md, /--tutor/);
});
