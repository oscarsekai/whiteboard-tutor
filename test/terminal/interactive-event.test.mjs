// 學習者在互動圖上按「問老師」送出的事件（T120）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeHome, newLesson, events, choices, say, sendTurn, waitInBackground } from '../helpers.mjs';
import { startServer, postEvent } from '../server-helpers.mjs';
import { interactive, placeholder, diagram } from '../interactive-helpers.mjs';

const TARGET = { board: 'redis_arch', id: 'w', excerpt: '拖拖看甲和乙' };
const body = (extra = {}) => ({
  name: 'learner_said', type: 'interactive', text: '為什麼會這樣？', target: TARGET, values: { a: 30, on: true, mode: '快' }, state: '甲 30、乙 20',
  ...extra,
});

test('T120 interactive 事件：合格的寫入並叫醒 wait；不合格 400；已下課 409；都不寫入', async () => {
  const h = makeHome();
  const dir = newLesson(h);
  const s = await startServer(h, dir);
  try {
    sendTurn(h, dir, [interactive('w'), choices()]);
    sendTurn(h, dir, [interactive('gone'), choices()]);
    sendTurn(h, dir, [diagram('gone'), choices()]);
    sendTurn(h, dir, [say('先看字'), placeholder('soon')], { part: true });
    const before = events(dir).length;
    const bad = async (extra, label) => assert.equal((await postEvent(s.url, body(extra))).status, 400, label);
    for (const id of ['nope', 'soon', 'gone']) await bad({ target: { ...TARGET, id } }, id);
    await bad({ target: { ...TARGET, board: 'other' } }, '別塊白板');
    await bad({ target: undefined }, '沒有 target');
    for (const f of Object.keys(TARGET)) {
      await bad({ target: { ...TARGET, [f]: undefined } }, `少了 ${f}`);
      await bad({ target: { ...TARGET, [f]: ' ' } }, `${f} 空白`);
    }
    await bad({ target: { ...TARGET, extra: 'x' } }, '多一個欄位');
    for (const values of [
      undefined, {}, [1], { a: [1] }, { a: null }, { a: 'x'.repeat(2000) },
    ]) await bad({ values }, JSON.stringify(values)?.slice(0, 40));
    for (const state of [undefined, '  ', 'x'.repeat(201)]) await bad({ state }, `state ${state?.length}`);
    for (const text of ['', '  ']) await bad({ text }, 'text 空白');
    assert.equal(events(dir).length, before);

    const { done } = waitInBackground(h, [dir, '--after', String(before)]);
    const ok = await postEvent(s.url, body({ state: `  ${'x'.repeat(200)} `, clientId: 'c-1' }));
    assert.equal(ok.status, 200);
    const woke = await done;
    assert.equal(woke.status, 0);
    const ev = events(dir).at(-1);
    assert.equal(ev.seq, ok.json.seq);
    const { seq, timestamp, turn, ...rest } = ev;
    assert.equal(turn, 4);
    assert.deepEqual(rest, body({ state: 'x'.repeat(200), clientId: 'c-1' }));
    assert.deepEqual([woke.events, woke.cursor], [[ev], seq]);

    h.run(['end', dir]);
    const after = events(dir).length;
    assert.equal((await postEvent(s.url, body())).status, 409);
    assert.equal(events(dir).length, after);
  } finally {
    await s.stop();
  }
});
