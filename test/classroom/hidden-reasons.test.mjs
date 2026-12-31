// 解題課下課前，停下來的原因裡沒有解答。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { after, test } from 'node:test';
import { PLAN_PARTS } from '../helpers.mjs';
import { addModel } from '../fake-model.mjs';
import { closeBrowser, contract, fakeComputer, withHome, withModel } from '../home-helpers.mjs';
import { COMMAND_TEACHER } from '../fake-teacher.mjs';
import { ANSWER, post, homeFile, edit, makeDefault } from './saved-lesson-helpers.mjs';

after(closeBrowser);
const HIDDEN = '老師程式的訊息可能寫著解答，下課前不顯示。';

// ---- X1 解題課下課前，停下來的原因裡沒有解答 ----
const noAnswer = async (home, id, code) => {
  const res = await home.api('GET', `/api/lessons/${id}`);
  assert.deepEqual(res.json.lesson.error, { code, detail: HIDDEN });
  assert.ok(!res.text.includes(ANSWER), 'API');
  assert.ok(!fs.readFileSync(homeFile(home, id), 'utf8').includes(ANSWER), '存檔');
};

test('X1 解題課：老師程式把教案印到標準錯誤就結束，連標題都沒印到，停下來的原因也沒有解答；其他課照常顯示', () => withHome({}, async (home) => {
  const printed = PLAN_PARTS.完整解答;
  home.teacher.handlers.turn = (call) => { call.stderr(printed); call.exit(1); };
  const id = await home.start('作業', { mode: 'homework' });
  await home.whenStatus(id, 'not_ready');
  await noAnswer(home, id, 'crashed');
  const page = await home.page(`/lessons/${id}`);
  await page.getByText(HIDDEN).waitFor();

  const other = await home.start('Redis');
  assert.ok((await home.whenStatus(other, 'not_ready')).error.detail.includes(ANSWER));
}));

test('X1b 解題課：模型 API 把收到的內容放進錯誤訊息，或老師吐出不帶標題的解答，都不會送出', () => withModel({}, async (home, service) => {
  home.teacher.handlers.turn = (call) => call.say(`答案是 ${ANSWER}\n`);
  const said = await home.start('作業', { mode: 'homework' });
  await home.whenStatus(said, 'not_ready');
  await noAnswer(home, said, 'no_content');

  await makeDefault(home, (await addModel(home, service)).id);
  const id = await home.start('作業', { mode: 'homework' });
  await home.whenStatus(id, 'ready');
  service.refuse = { status: 400, body: `bad request: ${ANSWER}` };
  await post(home, id, { kind: 'ask', type: 'chat', text: '然後呢' });
  const { error } = await home.whenStatus(id, 'interrupted');
  await noAnswer(home, id, error.code);
}));

contract('X1c 解題課：自己填的指令出錯時（start）也不送出它印的內容', async () => {
  const pc = fakeComputer();
  const file = pc.plant('bin/teacher.sh', COMMAND_TEACHER.replace("*)\necho", '*) echo "$prompt" >&2; exit 1 ;;\nnever)\necho'));
  fs.chmodSync(file, 0o755);
  await withHome({ h: pc.h, agents: [] }, async (home) => {
    const made = await home.api('POST', '/api/teachers', { kind: 'command', name: '我的指令', command: { file } });
    await makeDefault(home, made.json.id);
    const id = await home.start('作業', { mode: 'homework' });
    await home.whenStatus(id, 'not_ready');
    await noAnswer(home, id, 'start');
  });
});

test('X1d 解題課：存檔裡的原因帶著解答也不送出；下課之後的原因看得到，再繼續上又收起來', () => withHome({}, async (home) => {
  const id = await home.start('作業', { mode: 'homework' });
  await home.whenStatus(id, 'ready');
  edit(homeFile(home, id), (h) => ({ ...h, phase: 'interrupted', error: { code: 'crashed', detail: ANSWER } }));
  assert.equal((await home.lesson(id)).error.detail, HIDDEN);

  home.teacher.handlers.final = (call) => { call.stderr(`收尾時壞了 ${ANSWER}`); call.exit(1); };
  await post(home, id, { kind: 'end' });
  assert.match((await home.whenStatus(id, 'done')).error.detail, /收尾時壞了/);
  await post(home, id, { kind: 'reopen' });
  assert.equal((await home.lesson(id)).error.detail, HIDDEN);
}));
