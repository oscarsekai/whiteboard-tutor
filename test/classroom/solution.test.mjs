// 解一道題的課，下課前看不到教案裡的解答：A1–A6。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import { plan as planWith, sendTurn, VALID_BLUEPRINT } from '../helpers.mjs';
import { startServer } from '../server-helpers.mjs';
import { closeBrowser, openUpdates, withHome } from '../home-helpers.mjs';
import { plainTurn, until } from '../fake-teacher.mjs';

after(closeBrowser);

const ANSWER = '100000 × 0.01ms = 1s';
const HIDDEN = planWith({ 完整解答: '\n下課後就看得到解答' });
const post = (home, id, event) => home.api('POST', `/api/lessons/${id}/events`, event);
const planOf = async (home, id) => (await home.api('GET', `/api/lessons/${id}`)).json.blueprint;
const reviewOf = async (home, id) => (await home.api('GET', `/api/lessons/${id}/review`)).text;
/** 按「教案」，回傳面板上的字；看完關掉。 */
const panelText = async (page) => {
  await page.getByRole('button', { name: '教案', exact: true }).click();
  const text = await page.locator('.wb-panel.is-open pre').innerText();
  await page.locator('.wb-panel').getByRole('button', { name: '關閉' }).click();
  return text;
};
const assertHidden = (plan, where) => {
  assert.ok(!plan.includes(ANSWER), `${where}：沒有解答`);
  assert.equal(plan.trim(), HIDDEN.trim(), `${where}：解答的位置說明下課後看得到，其他七段照常`);
};

test('A1、A2、A4、A5 解題課：下課前 API、教案面板與從頭重播都沒有解答；下課後都有，複習包也有；再繼續上又藏起來；老師收到的一直是完整的', () => withHome({}, async (home) => {
  const id = await home.start('單執行緒做得完嗎', { mode: 'homework' });
  await home.whenStatus(id, 'ready');
  assertHidden(await planOf(home, id), 'API');
  const page = await home.page(`/lessons/${id}`);
  await page.getByRole('button', { name: '繼續上課' }).waitFor(); // 還沒按之前也看得到教案
  assertHidden(await panelText(page), '教案面板');

  await post(home, id, { kind: 'end' });
  await home.whenStatus(id, 'done');
  assert.equal(await planOf(home, id), VALID_BLUEPRINT);
  assert.ok((await reviewOf(home, id)).includes(ANSWER), '複習包');
  await page.reload();
  assert.ok((await panelText(page)).includes(ANSWER));

  await post(home, id, { kind: 'reopen' });
  assertHidden(await planOf(home, id), '按了再繼續上');
  await post(home, id, { kind: 'ask', type: 'chat', text: '再講一次' });
  await home.whenStatus(id, 'ready');
  assertHidden(await planOf(home, id), '又上了一回合');
  await page.reload();
  await page.getByRole('button', { name: '從頭重播' }).click();
  assertHidden(await panelText(page), '從頭重播');

  const turns = home.teacher.calls.filter((c) => ['turn', 'final'].includes(c.step));
  assert.equal(turns.length, 3);
  for (const c of turns) assert.ok(c.prompt.includes(VALID_BLUEPRINT.trim()), `${c.step}：老師收到完整的教案`);
}));

test('A2 按了再繼續上、沒發問就離開：再打開是上完了，解答也看得到；只是斷線重連的不算離開；拿到終端機打開也看得到', () => withHome({}, async (home) => {
  const id = await home.start('單執行緒做得完嗎', { mode: 'homework' });
  await home.whenStatus(id, 'ready');
  await post(home, id, { kind: 'end' });
  const { total } = await home.whenStatus(id, 'done');
  await home.api('PUT', `/api/lessons/${id}/seen`, { seen: total });
  const page = await home.page(`/lessons/${id}`);
  await page.getByRole('button', { name: '再繼續上' }).click();
  await page.locator('.wb-input input').waitFor();
  assertHidden(await panelText(page), '按了再繼續上');
  const again = openUpdates(home, id, total);
  await until(() => again.updates.length, '重新連上');
  again.close();
  assertHidden(await planOf(home, id), '重新連上');

  const server = await startServer(home.h, home.lessonDir(id));
  try {
    assert.equal((await (await fetch(new URL('lesson', server.url))).json()).blueprint, VALID_BLUEPRINT, '終端機的白板頁');
  } finally {
    await server.stop();
  }

  await page.reload();
  await page.getByRole('button', { name: '再繼續上' }).waitFor();
  assert.ok((await panelText(page)).includes(ANSWER));
}));

test('A1 老師寫回合時誤把整份教案吐出來：停下來的原因裡也沒有解答', () => withHome({ teacher: { turn: (call) => call.say(VALID_BLUEPRINT) } }, async (home) => {
  const id = await home.start('單執行緒做得完嗎', { mode: 'homework' });
  const { error } = await home.whenStatus(id, 'not_ready');
  assert.deepEqual(error, { code: 'no_content', detail: '老師程式的訊息可能寫著解答，下課前不顯示。' });
  assert.ok(!(await home.api('GET', `/api/lessons/${id}`)).text.includes(ANSWER));
}));

test('A3 弄懂觀念的課：教案照舊是完整的（準備考試的課見 home-exam）', () => withHome({}, async (home) => {
  const id = await home.start('Redis', { mode: 'topic' });
  await home.whenStatus(id, 'ready');
  assert.equal(await planOf(home, id), VALID_BLUEPRINT);
}));

test('A4 終端機開的解題課：白板頁、首頁與還沒下課就停掉時留下的複習包都沒有解答；下課後都有', () => withHome({}, async (home) => {
  const { dir } = JSON.parse(home.h.run(['new', '--title', '作業', '--mode', 'homework']).stdout);
  assert.equal(home.h.run(['plan', dir, '-'], { input: VALID_BLUEPRINT }).status, 0);
  sendTurn(home.h, dir, plainTurn(1));
  const id = path.basename(dir);
  const review = () => fs.readFileSync(path.join(dir, 'review.html'), 'utf8');
  const onBoard = async (server) => (await (await fetch(new URL('lesson', server.url))).json()).blueprint;

  let server = await startServer(home.h, dir);
  try {
    assertHidden(await onBoard(server), '白板頁');
    assertHidden(await planOf(home, id), '首頁');
    await server.stop();
    assert.ok(!review().includes(ANSWER), '還沒下課的複習包');

    server = await startServer(home.h, dir);
    assert.equal(home.h.run(['end', dir]).status, 0);
    sendTurn(home.h, dir, plainTurn(2).slice(0, 2), { final: true });
    assert.equal(await onBoard(server), VALID_BLUEPRINT);
  } finally {
    await server.stop();
  }
  assert.ok(review().includes(ANSWER), '下課後的複習包');
  await until(async () => (await planOf(home, id)) === VALID_BLUEPRINT, '首頁也看得到');
}));

test('A6 老師寫教案時收到的規定：解題課的最後答案只寫在「完整解答」', () => withHome({}, async (home) => {
  await home.whenStatus(await home.start('分數除法', { mode: 'homework' }), 'ready');
  assert.match(home.teacher.of('plan')[0].prompt, /解一道題的課，最後答案[^\n]*只寫在「完整解答」/);
}));
