// 試講自訂老師的口吻：T26、T28、T29。
import assert from 'node:assert/strict';
import { choices, question, sleep, say } from '../helpers.mjs';
import { asked, gate, until } from '../fake-teacher.mjs';
import { contract, withHome } from '../home-helpers.mjs';

const GRANNY = { name: '阿嬤', how: '講話慢慢來，常常說「你看喔」。', color: '#f3c9c0' };
const code = (res) => [res.status, res.json?.error?.code];
/** 學習者寫的那一段，跟它前面的內容。 */
const voiceIn = (prompt) => {
  const at = prompt.lastIndexOf('〈學習者寫的名字〉');
  return at < 0 ? null : { before: prompt.slice(0, at), text: prompt.slice(at, prompt.indexOf('〈講話方式結束〉', at)) };
};

// ---- 試講 ----
const tryVoice = (home, more = {}) => home.api('POST', '/api/tutors/try', { name: '阿嬤', how: GRANNY.how, ...more });

contract('設計 T26 試講：沒測過先檢查，再照這個口吻講固定的題目；不寫進任何課程', () => withHome({}, async (home) => {
  const res = await tryVoice(home);
  assert.deepEqual([res.status, res.json], [200, { text: '這件事我慢慢講給你聽。' }]);
  assert.deepEqual(home.teacher.calls.map((c) => c.step), ['check', 'check', 'check', 'voice']);
  const { prompt } = home.teacher.of('voice')[0];
  assert.match(asked({ prompt }), /為什麼名人一發文，社群網站就塞住/);
  assert.match(voiceIn(prompt).text, /你看喔/);
  assert.deepEqual((await home.api('GET', '/api/lessons')).json.lessons, []);
  assert.equal((await tryVoice(home, { name: '' })).status, 200, '名字還沒取也能試');
  assert.deepEqual(code(await tryVoice(home, { how: ' ' })), [400, 'invalid']);
  assert.deepEqual(code(await tryVoice(home, { how: '字'.repeat(301) })), [400, 'invalid']);
  assert.deepEqual(code(await tryVoice(home, { lessonId: 'nope' })), [404, 'not_found']);
}));

contract('設計 T26 上課頁的試講用那一堂的模型', () => withHome({ agents: ['claude', 'codex'] }, async (home) => {
  const lesson = await home.start('課');
  await home.whenStatus(lesson, 'ready');
  assert.equal((await home.api('PATCH', `/api/lessons/${lesson}`, { teacher: { sourceId: 'codex' } })).status, 200);
  await tryVoice(home, { lessonId: lesson });
  await tryVoice(home);
  assert.deepEqual(home.teacher.of('voice').map((c) => c.agent), ['codex', 'claude']);
}));

contract('設計 T28 試講失敗、逾時、檢查沒過、沒有 AI：說明原因', async () => {
  await withHome({ times: 'voice=4000' }, async (home) => {
    home.teacher.handlers.check = async (call) => { await sleep(4500); await home.teacher.defaults.check(call); };
    assert.equal((await tryVoice(home)).status, 200, '檢查花的時間不算');
    home.teacher.handlers.voice = (call) => call.closed;
    assert.deepEqual(code(await tryVoice(home)), [409, 'timeout']);
    await until(() => home.teacher.running().length === 0, '程序停掉');
    home.teacher.handlers.voice = (call) => { call.stderr('quota exceeded'); call.exit(1); };
    assert.deepEqual(code(await tryVoice(home)), [409, 'failed']);
    home.teacher.handlers.voice = () => {};
    assert.deepEqual(code(await tryVoice(home)), [409, 'failed']);
  });
  await withHome({ teacher: { check: (call) => call.say('不照格式\n') } }, async (home) => {
    const res = await tryVoice(home);
    assert.deepEqual(code(res), [409, 'check_failed']);
    assert.match(res.json.error.message, /沒通過/);
  });
  await withHome({ agents: [] }, async (home) => assert.deepEqual(code(await tryVoice(home)), [409, 'no_teacher']));
});

contract('設計 T29 試講：後按的取消前一個；關掉表單就停掉 AI；兩堂課在寫時仍能試講', () => {
  const writing = gate();
  return withHome({ teacher: { async turn(call) {
    await writing.wait();
    call.commands([say('好'), question('q', '<p>題目</p>', 'board', '白板'), choices(['甲', '乙'], 'quiz')]);
  } } }, async (home) => {
    const lessons = [await home.start('一'), await home.start('二')];
    await until(() => home.teacher.of('turn').length === 2, '兩堂都在寫');
    assert.equal((await tryVoice(home)).status, 200);
    home.teacher.handlers.voice = (call) => call.closed;
    const first = tryVoice(home);
    await until(() => home.teacher.of('voice').length === 2, '第一個開始講');
    home.teacher.handlers.voice = home.teacher.defaults.voice;
    const second = await tryVoice(home);
    assert.deepEqual(code(await first), [409, 'replaced']);
    assert.equal(second.status, 200);
    home.teacher.handlers.voice = (call) => call.closed;
    const writers = home.teacher.running();
    assert.equal(home.teacher.runningTeachers(), 2, '兩堂課的還在寫');
    const leaving = new AbortController();
    const left = fetch(
      new URL('/api/tutors/try', home.base),
      {
        method: 'POST', headers: { ...home.headers(), 'content-type': 'application/json' }, body: JSON.stringify({ how: '慢慢講' }),
        signal: leaving.signal,
      },
    ).catch(() => 'left');
    await until(() => home.teacher.of('voice').length === 4, '開始講');
    leaving.abort();
    assert.equal(await left, 'left');
    await until(() => home.teacher.running().every((pid) => writers.includes(pid)), '試講的 AI 停掉', 5000);
    assert.equal(home.teacher.runningTeachers(), 2, '停掉試講的，兩堂課的還在寫');
    await Promise.race([home.teacher.of('voice').at(-1).closed, sleep(5000).then(() => assert.fail('對外的連線沒有關'))]);
    writing.open();
    for (const id of lessons) await home.whenStatus(id, 'ready');
  });
});
