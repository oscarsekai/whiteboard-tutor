// 英文版的 server：記住介面語言、英文開課、英文教案與藏答案、英文課的快速回應、試講。後面是假的 AI。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { ENGLISH_PLAN, ENGLISH_TITLES, englishPlan, englishTeacher, plan } from '../english-helpers.mjs';
import { asked, until } from '../fake-teacher.mjs';
import { contract, enter, raw, withHome } from '../home-helpers.mjs';
import { choices, question, say, write } from '../helpers.mjs';

const HAN = /\p{Script=Han}/u;
const prefs = async (home) => (await home.api('GET', '/api/preferences')).json;
const code = (res) => [res.status, res.json?.error?.code];
const saved = (home, id) => JSON.parse(fs.readFileSync(path.join(home.lessonDir(id), 'lesson.json'), 'utf8'));

test('英文版 T2 語言記得住：沒選過是 null；老師和語言各存各的，重開 server 還在', () => withHome({}, async (home) => {
  assert.equal((await prefs(home)).language, null);
  assert.equal((await home.api('PUT', '/api/preferences', { tutor: 'chef' })).json.language, null);
  const picked = await home.api('PUT', '/api/preferences', { language: 'en' });
  assert.deepEqual([picked.status, picked.json.language, picked.json.tutor], [200, 'en', 'chef']);
  assert.equal(picked.json.tutors[0].name, '文老師', 'API 的內建老師維持中文');
  assert.equal((await home.api('PUT', '/api/preferences', { tutor: 'fixer' })).json.language, 'en');
  await home.restart();
  assert.deepEqual([(await prefs(home)).language, (await prefs(home)).tutor], ['en', 'fixer']);
  for (const bad of [{}, { language: 'ja' }, { language: null }, { language: 'en', tutor: 'nobody' }])
    assert.deepEqual(code(await home.api('PUT', '/api/preferences', bad)), [400, 'invalid'], JSON.stringify(bad));
  assert.deepEqual([(await prefs(home)).language, (await prefs(home)).tutor], ['en', 'fixer'], '不合格的不會改到');
}));

contract('英文版 T2 開課、上課中換老師、刪掉選中的自訂老師，都不會蓋掉語言', () => withHome({ teacher: englishTeacher() }, async (home) => {
  await home.api('PUT', '/api/preferences', { language: 'en' });
  const own = (await home.api('POST', '/api/tutors', { formId: 'a', name: 'Grandma', how: 'Slow and warm', color: '#f3c9c0' })).json;
  const id = await home.start('How Redis works', { language: 'en', tutor: own.id });
  await home.whenStatus(id, 'ready');
  assert.equal((await prefs(home)).language, 'en');
  await home.api('PATCH', `/api/lessons/${id}`, { tutor: 'chef' });
  assert.deepEqual([(await prefs(home)).language, (await prefs(home)).tutor], ['en', 'chef']);
  await home.api('PUT', '/api/preferences', { tutor: own.id });
  await home.api('DELETE', `/api/tutors/${own.id}`);
  assert.deepEqual([(await prefs(home)).language, (await prefs(home)).tutor], ['en', 'steady']);
}));

contract('英文版 T5 英文開課：lesson.json 記 en；老師收到英文課規則、英文老師與英文教案標題', () => withHome({ teacher: englishTeacher() }, async (home) => {
  const id = await home.start('How Redis works', { language: 'en', tutor: 'steady' });
  await home.whenStatus(id, 'ready');
  assert.equal(saved(home, id).language, 'en');
  assert.equal(saved(home, id).format, 2);
  assert.equal((await home.lesson(id)).language, 'en');
  for (const step of ['plan', 'turn']) {
    const { prompt } = home.teacher.of(step)[0];
    assert.match(prompt, /這堂課用英文上/);
    assert.match(prompt, /Professor Wen/);
    for (const title of ENGLISH_TITLES) assert.ok(prompt.includes(`## ${title}`), title);
  }
  assert.equal(home.teacher.of('plan').length, 1, '英文教案一次就過');
  await home.api('PATCH', `/api/lessons/${id}`, { title: 'Redis' });
  await home.api('PATCH', `/api/lessons/${id}`, { tutor: 'chef' });
  assert.equal(saved(home, id).language, 'en', '改名、換老師不會弄丟語言');
}));

contract('英文版 T5 沒帶語言是中文，內容沒有英文課規則；不認得的語言 400', () => withHome({}, async (home) => {
  const id = await home.start('Redis');
  await home.whenStatus(id, 'ready');
  assert.equal((await home.lesson(id)).language, 'zh-Hant');
  assert.ok(!home.teacher.calls.some((c) => /這堂課用英文上|Professor Wen/.test(c.prompt)));
  assert.deepEqual(code(await home.api('POST', '/api/lessons', { topic: 'x', mode: 'topic', language: 'fr' })), [400, 'invalid']);
}));

contract('英文版 T6 英文教案缺段、順序錯、用中文標題都退回重寫，說明是英文', () => {
  const parts = Object.entries(ENGLISH_PLAN);
  const swapped = [parts[1], parts[0], ...parts.slice(2)].map(([t, x]) => `## ${t}\n${x}`).join('\n\n');
  const bad = [englishPlan({ [ENGLISH_TITLES[4]]: null }), swapped, plan()];
  return withHome({ teacher: englishTeacher({ plan: (call) => call.say(bad.shift() ?? englishPlan()) }) }, async (home) => {
    const id = await home.start('How Redis works', { language: 'en' });
    await home.whenStatus(id, 'not_ready');
    const plans = home.teacher.of('plan').map(asked);
    assert.match(plans[1], new RegExp(`Missing section “## ${ENGLISH_TITLES[4]}”`));
    assert.match(plans[2], /Sections are out of order: section 1 must be/);
    const { error } = await home.lesson(id);
    assert.equal(error.code, 'bad_plan');
    assert.match(error.detail, /Missing section/, '中文標題的教案不合格');
    await home.api('POST', `/api/lessons/${id}/events`, { kind: 'retry' });
    await home.whenStatus(id, 'ready');
  });
});

/** 全部拿得到的地方都找一遍：課程資訊、清單、推送。 */
async function everythingSeen(home, id) {
  return JSON.stringify([(await home.api('GET', `/api/lessons/${id}`)).json, (await home.api('GET', '/api/lessons')).json]);
}

contract('英文版 T7 英文解題課：下課前教案沒有解答，其他七段照樣看得到；下課後看得到', () => withHome({ teacher: englishTeacher() }, async (home) => {
  const id = await home.start('Solve 2x + 3 = 11', { language: 'en', mode: 'homework' });
  await home.whenStatus(id, 'ready');
  const before = (await home.api('GET', `/api/lessons/${id}`)).json.blueprint;
  assert.ok(!(await everythingSeen(home, id)).includes('SECRET-SOLUTION'));
  assert.match(before, /## Full solution\n\nYou can see the solution after class$/);
  assert.match(before, /EXAM-QUESTION/, '解題課的換情境題照樣看得到');
  await home.api('POST', `/api/lessons/${id}/events`, { kind: 'end' });
  await home.whenStatus(id, 'done');
  assert.match((await home.api('GET', `/api/lessons/${id}`)).json.blueprint, /SECRET-SOLUTION/);
  await home.api('POST', `/api/lessons/${id}/events`, { kind: 'reopen' });
  assert.ok(!(await everythingSeen(home, id)).includes('SECRET-SOLUTION'), '再繼續上又藏起來');
}));

contract('英文版 T7 英文備考課：下課前只有目標第一行與來源；下課後看得到整份', () => withHome({
  teacher: englishTeacher({
    plan: (call) => call.say(englishPlan({ Sources: 'https://redis.io/docs/\nNot checked online\nThe answer is SECRET-SOLUTION' })),
  }),
}, async (home) => {
  const id = await home.start('Chapter 3', { language: 'en', mode: 'exam', detail: 'tomorrow' });
  await home.whenStatus(id, 'ready');
  const before = (await home.api('GET', `/api/lessons/${id}`)).json.blueprint;
  assert.equal(
    before,
    '## What you will be able to do\nExplain why Redis is fast\n\n' +
      '## Sources\n- https://redis.io/docs/\n- Not checked online\n\nYou can see the full lesson plan after class',
  );
  assert.ok(!/SECRET-SOLUTION|EXAM-QUESTION/.test(await everythingSeen(home, id)));
  await home.api('POST', `/api/lessons/${id}/events`, { kind: 'end' });
  await home.whenStatus(id, 'done');
  assert.match((await home.api('GET', `/api/lessons/${id}`)).json.blueprint, /EXAM-QUESTION[\s\S]*SECRET-SOLUTION/);
}));

contract('英文版 T7 英文課停下來的原因也不漏答案：多出來的標題、老師印出來的原文', () => withHome({
  teacher: englishTeacher({ plan: (call) => call.say(`${englishPlan()}\n## The answer is “SECRET-SOLUTION”; really\nx\n`) }),
}, async (home) => {
  for (const mode of ['homework', 'exam']) {
    home.teacher.handlers.plan = (call) => call.say(`${englishPlan()}\n## The answer is “SECRET-SOLUTION”; really\nx\n`);
    const id = await home.start('Solve it', { language: 'en', mode });
    const { error } = await home.whenStatus(id, 'not_ready');
    assert.equal(error.code, 'bad_plan');
    assert.match(error.detail, /There is an extra section; the only sections allowed are/);
    assert.ok(!(await everythingSeen(home, id)).includes('SECRET-SOLUTION'));
    home.teacher.handlers.plan = (call) => { call.say('SECRET-SOLUTION'); call.stderr('SECRET-SOLUTION\n'); call.exit(1); };
    await home.api('POST', `/api/lessons/${id}/events`, { kind: 'retry' });
    const failed = await until(async () => {
      const l = await home.lesson(id);
      return l.status === 'not_ready' && l.error?.code !== 'bad_plan' && l;
    }, '失敗');
    assert.ok(!(await everythingSeen(home, id)).includes('SECRET-SOLUTION'));
    assert.ok(!HAN.test(failed.error.detail), failed.error.detail);
  }
}));

contract('英文版 T8 英文課只收英文的快速回應，「不知道」記成英文；中文課反過來', () => withHome({
  teacher: englishTeacher({
    turn: (call) =>
      call.commands([
        say('Here is a question'),
        write('b', '<p>Board</p>', 'one', 'One'),
        question('q', '<p>Which one?</p>', 'one'),
        { ...choices(['A', 'B']), about: 'quiz' },
      ]),
  }),
}, async (home) => {
  const quick = (id, text) => home.api('POST', `/api/lessons/${id}/events`, { kind: 'ask', type: 'quick', text });
  const en = await home.start('How Redis works', { language: 'en' });
  await home.whenStatus(en, 'ready');
  for (const text of ['沒聽懂，換個方式講', '不知道', 'Anything']) assert.deepEqual(code(await quick(en, text)), [400, 'invalid'], text);
  assert.equal((await home.api('POST', `/api/lessons/${en}/events`, { kind: 'answer', turn: 1, dontKnow: true })).status, 200);
  await until(async () => (await home.lesson(en)).turns === 2, '第二回合');
  assert.match(asked(home.teacher.of('turn')[1]), /"text":"I don’t know"/);
  await home.whenStatus(en, 'ready');
  assert.equal((await quick(en, 'Give an example')).status, 200);
}));

contract('英文版 T9 沒有 language 的舊課是中文，只收中文的快速回應', () => withHome({}, async (home) => {
  const id = await home.start('Redis');
  await home.whenStatus(id, 'ready');
  const file = path.join(home.lessonDir(id), 'lesson.json');
  const { language: _, ...old } = saved(home, id);
  fs.writeFileSync(file, JSON.stringify(old));
  assert.equal((await home.lesson(id)).language, 'zh-Hant');
  const quick = (text) => home.api('POST', `/api/lessons/${id}/events`, { kind: 'ask', type: 'quick', text });
  assert.deepEqual(code(await quick('Give an example')), [400, 'invalid']);
  assert.equal((await quick('舉個例子')).status, 200);
}));

contract('英文版：老師漏寫的由程式補英文；英文的講解上限比較長', () => {
  const long = `${'word '.repeat(80)}end`; // 323 個字母
  return withHome(
    { teacher: englishTeacher({ turn: (call) => call.commands([say(long), write('b', '<p>Board</p>', 'one', 'One')]) }) },
    async (home) => {
      const id = await home.start('How Redis works', { language: 'en' });
      await home.whenStatus(id, 'ready');
      const file = path.join(home.lessonDir(id), 'commands.jsonl');
      const commands = fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
      assert.equal(commands[0].words, long);
      assert.deepEqual(commands.at(-1).options, ['Continue', 'Explain it another way']);
    });
});

contract('英文版 T11 試講照給的語言；上課中照那堂課的語言。名字照學習者寫的', () => withHome({ teacher: englishTeacher() }, async (home) => {
  const attempt = async (more) => {
    const res = await home.api('POST', '/api/tutors/try', { name: '阿嬤', how: '講慢一點', ...more });
    assert.equal(res.status, 200, res.text);
    return home.teacher.of('voice').at(-1).prompt;
  };
  assert.match(await attempt({ language: 'en' }), /一律用英文講[\s\S]*阿嬤/);
  assert.match(await attempt({}), /繁體中文，2 到 3 句/);
  assert.deepEqual(code(await home.api('POST', '/api/tutors/try', { how: 'x', language: 'fr' })), [400, 'invalid']);
  const own = (await home.api('POST', '/api/tutors', { formId: 'a', name: '阿嬤', how: '講慢一點', color: '#f3c9c0' })).json;
  const id = await home.start('How Redis works', { language: 'en', tutor: own.id });
  await home.whenStatus(id, 'ready');
  assert.match(await attempt({ lessonId: id, language: 'zh-Hant' }), /一律用英文講/, '上課中以那堂課為準');
  const { prompt } = home.teacher.of('turn')[0];
  assert.match(prompt, /這堂課用英文上[\s\S]*〈學習者寫的名字〉阿嬤/);
}));

test('英文版 T11 名字算寬度：全形 2、半形 1，上限 24；內建老師的英文名字也不能重複', () => withHome({}, async (home) => {
  let n = 0;
  const add = (name) => home.api('POST', '/api/tutors', { formId: `f${n++}`, name, how: 'x', color: '#f3c9c0' });
  for (const name of ['a'.repeat(24), '字'.repeat(12), `${'字'.repeat(11)}ab`]) assert.equal((await add(name)).status, 201, name);
  for (const name of ['a'.repeat(25), '字'.repeat(13), `${'字'.repeat(12)}a`])
    assert.deepEqual(code(await add(name)), [400, 'invalid'], name);
  for (const name of ['Chef', 'professor wen', '廚師']) assert.deepEqual(code(await add(name)), [409, 'name_taken'], name);
}));

test('英文版：還沒進首頁的錯誤頁，照存好的語言，沒有就照瀏覽器', () => withHome({}, async (home) => {
  const visit = async (language) => (await raw(home.base, '/', { headers: language ? { 'accept-language': language } : {} })).text;
  const english = await visit('en-US,en;q=0.9,zh-TW;q=0.8');
  assert.match(english, /<html lang="en">/);
  assert.ok(!HAN.test(english), english);
  for (const zh of ['zh-TW,zh;q=0.9,en;q=0.8', undefined]) assert.match(await visit(zh), /<html lang="zh-Hant">[\s\S]*要從終端機打開/);
  await home.api('PUT', '/api/preferences', { language: 'en' });
  assert.match(await visit('zh-TW'), /<html lang="en">/);
  assert.equal(await enter(new URL('/enter?code=used', home.base).href), null);
}));
