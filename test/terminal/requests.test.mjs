// 對終端機的白板 server 送欄位不對的請求：T51。
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { choices, events, makeHome, newLesson, say, sendTurn, write } from '../helpers.mjs';
import { startServer } from '../server-helpers.mjs';

const h = makeHome();
const dir = newLesson(h);
sendTurn(h, dir, [write('intro', '<p>開場</p>', 'redis_arch', 'Redis'), say('開場'), choices(['繼續', '換例子'])]);
const server = await startServer(h, dir);
after(() => server.stop());

const send = async (target, body, headers = { 'content-type': 'application/json' }) => {
  const res = await fetch(new URL(target, server.url), { method: 'POST', headers, body });
  return [res.status, await res.json()];
};
const said = (more) => ({ name: 'learner_said', ...more });
const TYPES = 'type 只能是 chat、quick、choice、item、interactive、terminal';
const TARGET = 'target 要剛好是 {board, id, excerpt}，三個都不能是空的';

test('T51 送到終端機白板 server 的欄位不對：代碼 400 與說明照舊，什麼都沒有寫進課裡', async () => {
  const before = events(dir);
  const choice = (more) => said({ type: 'choice', text: '繼續', ...more });
  const cases = [
    ['/event', '{壞掉', '要是 JSON 物件'], ['/event', null, '要是 JSON 物件'], ['/event', 3, '要是 JSON 物件'],
    ['/event', {}, 'name 只能是 learner_said 或 lesson_ended'], ['/event', { name: 5 }, 'name 只能是 learner_said 或 lesson_ended'],
    ['/event', said({ text: '沒有 type' }), TYPES], ['/event', said({ type: 'later', text: '你好' }), TYPES],
    ['/event', said({ type: 'chat' }), 'text 不能是空的'], ['/event', said({ type: 'chat', text: 5 }), 'text 不能是空的'],
    ['/event', said({ type: 'chat', text: '  ' }), 'text 不能是空的'], ['/event', said({ type: 'later' }), TYPES],
    ['/event', said({ type: 'terminal', text: '你好' }), 'terminal 只能由 say 寫入'],
    ['/event', said({ type: 'material', text: '你好' }), 'material 只能經由白板頁的上傳檔案、貼網址寫入'],
    ['/event', choice({}), 'choice 要帶 about（next、quiz、write）'],
    ['/event', choice({ about: 'next' }), 'choice 要帶 forTurn'], ['/event', choice({ about: 'next', forTurn: 1.5 }), 'choice 要帶 forTurn'],
    ['/event', choice({ about: 'next', forTurn: 1 }), 'choice 要帶 optionIndex'],
    ['/event', choice({ about: 'next', forTurn: 9, optionIndex: 0 }), '第 9 回合沒有選項'],
    ['/event', choice({ about: 'quiz', forTurn: 1, optionIndex: 0 }), 'about 要跟第 1 回合的選項一致（next）'],
    ['/event', choice({ about: 'next', forTurn: 1, optionIndex: 2 }), 'optionIndex 超出第 1 回合的選項數'],
    ['/event', said({ type: 'item', text: '這是什麼' }), TARGET],
    ['/event', said({ type: 'item', text: '這是什麼', target: { board: 'a', id: 'b', excerpt: ' ' } }), TARGET],
    ['/event', said({ type: 'item', text: '這是什麼', target: { board: 'a', id: 'b', excerpt: 'c', more: 1 } }), TARGET],
    ['/tutor', { tutor: 5 }, '老師只能是 steady、gossip、detective、chef、fixer，收到 5'],
    ['/tutor', 'null', '老師只能是 steady、gossip、detective、chef、fixer，收到 undefined'],
    ['/material/url', '{壞掉', '要是 JSON 物件'], ['/material/url', [], '要是 JSON 物件'],
    ['/material/url', {}, '網址要以 http:// 或 https:// 開頭'], ['/material/url', { url: 5 }, '網址要以 http:// 或 https:// 開頭'],
  ];
  for (const [target, body, message] of cases) {
    const text = typeof body === 'string' ? body : JSON.stringify(body);
    assert.deepEqual(await send(target, text), [400, { error: message }], `${target} ${text}`);
  }
  assert.deepEqual(events(dir), before);
});

test('T51 不影響內容的欄位不對：當成沒給，照樣收下', async () => {
  const [status] = await send('/event', JSON.stringify(said({ type: 'chat', text: '你好', clientId: 5, forTurn: 'x', later: 1 })));
  assert.equal(status, 200);
  const { type, text, ...rest } = events(dir).at(-1);
  assert.deepEqual([type, text, 'clientId' in rest, 'forTurn' in rest, 'later' in rest], ['chat', '你好', false, false, false]);
  const [added] = await send('/material/url', JSON.stringify({ url: 'https://example.com/a', text: 5, forTurn: 'x', clientId: 5 }));
  assert.equal(added, 200);
  const material = events(dir).at(-1);
  assert.deepEqual([material.text, material.material, 'clientId' in material], ['', { kind: 'url', url: 'https://example.com/a' }, false]);
});

test('T51 下課之後送欄位不對的教材：先說已經下課', async () => {
  assert.equal(h.run(['end', dir]).status, 0);
  assert.deepEqual(await send('/material/url', '{}'), [409, { error: '已經下課' }]);
});
