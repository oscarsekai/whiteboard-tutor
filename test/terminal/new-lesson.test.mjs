// 開課：T1、T2、T34、T53、T70。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { makeHome, newLesson, today, events, tempDir, choices, write, sendTurn, VALID_BLUEPRINT } from '../helpers.mjs';
import { startServer, request } from '../server-helpers.mjs';

test('T1 new 建立白板課資料夾、lesson.json 與 session_started', () => {
  const h = makeHome();
  const cwd = tempDir();
  fs.writeFileSync(path.join(cwd, 'notes.pdf'), 'x');
  const r = h.run(
    ['new', '--title', 'Redis 為什麼快？', '--input', '我想學 Redis 為什麼快', '--source', './notes.pdf', '--source', 'https://redis.io/docs/'],
    { cwd },
  );
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  const expected = path.join(h.home, 'lessons', `${today()}-Redis-為什麼快`);
  assert.equal(out.dir, expected);
  assert.ok(path.isAbsolute(out.dir));
  assert.equal(out.cursor, 1);
  const lesson = JSON.parse(fs.readFileSync(path.join(expected, 'lesson.json'), 'utf8'));
  assert.equal(lesson.id, `${today()}-Redis-為什麼快`);
  assert.equal(lesson.title, 'Redis 為什麼快？');
  assert.equal(lesson.input, '我想學 Redis 為什麼快');
  assert.equal(lesson.mode, 'topic');
  assert.deepEqual(lesson.sources, [path.join(cwd, 'notes.pdf'), 'https://redis.io/docs/']);
  assert.equal(lesson.tone, null);
  assert.equal(lesson.tutor, 'steady');
  assert.equal(lesson.format, 2);
  assert.match(lesson.createdAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  const ev = events(expected);
  assert.equal(ev.length, 1);
  assert.equal(ev[0].name, 'session_started');
  assert.equal(ev[0].seq, 1);
  assert.equal(ev[0].turn, 0);
  assert.match(ev[0].timestamp, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
});

test('T1 本機教材不存在時非 0 結束、不建立資料夾', () => {
  const h = makeHome();
  const cwd = tempDir();
  const r = h.run(['new', '--title', 'Redis', '--source', './不存在.pdf'], { cwd });
  assert.notEqual(r.status, 0);
  assert.equal(r.stdout, '');
  assert.ok(r.stderr.length > 0);
  assert.ok(!fs.existsSync(path.join(h.home, 'lessons')) || fs.readdirSync(path.join(h.home, 'lessons')).length === 0);
});

test('T2 同一天同標題加 -2；全是標點時用 lesson', () => {
  const h = makeHome();
  const a = JSON.parse(h.run(['new', '--title', 'Redis 為什麼快？']).stdout).dir;
  const before = fs.readFileSync(path.join(a, 'lesson.json'), 'utf8');
  const b = JSON.parse(h.run(['new', '--title', 'Redis 為什麼快？']).stdout).dir;
  assert.equal(path.basename(b), `${today()}-Redis-為什麼快-2`);
  assert.equal(fs.readFileSync(path.join(a, 'lesson.json'), 'utf8'), before);
  const c = JSON.parse(h.run(['new', '--title', '？？？']).stdout).dir;
  assert.equal(path.basename(c), `${today()}-lesson`);
});

test('new 的其他欄位與錯誤', () => {
  const h = makeHome();
  const r = h.run(['new', '--title', 'あいう日本語 abc', '--mode', 'exam', '--tone', '像說書人']);
  assert.equal(r.status, 0, r.stderr);
  const dir = JSON.parse(r.stdout).dir;
  assert.equal(path.basename(dir), `${today()}-日本語-abc`);
  const lesson = JSON.parse(fs.readFileSync(path.join(dir, 'lesson.json'), 'utf8'));
  assert.equal(lesson.mode, 'exam');
  assert.equal(lesson.tone, '像說書人');
  assert.equal(lesson.input, null);
  for (const args of [['new'], ['new', '--title', 'x', '--mode', 'quiz']]) {
    const bad = h.run(args);
    assert.notEqual(bad.status, 0);
    assert.equal(bad.stdout, '');
  }
  const long = h.run(['new', '--title', 'a'.repeat(39) + '-b-c']);
  assert.equal(path.basename(JSON.parse(long.stdout).dir), `${today()}-${'a'.repeat(39)}`);
});

const OWN = 'my-0b9f3f0e';
const headOf = (dir) => JSON.parse(fs.readFileSync(path.join(dir, 'lesson.json'), 'utf8'));
const preferences = (h) => path.join(h.home, 'preferences.json');
const FIVE = /steady、gossip、detective、chef、fixer/;

test('T34 new、tutor 只收五位內建老師；不認得的、自訂的編號報錯並列出五位', () => {
  const h = makeHome();
  for (const id of ['steady', 'gossip', 'detective', 'chef', 'fixer']) {
    const r = h.run(['new', '--title', id, '--tutor', id]);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(headOf(JSON.parse(r.stdout).dir).tutor, id);
  }
  const dir = newLesson(h, '換老師');
  const before = [
    fs.readFileSync(path.join(dir, 'lesson.json'), 'utf8'), fs.readFileSync(preferences(h), 'utf8'),
    fs.readdirSync(path.join(h.home, 'lessons')).length,
  ];
  for (const id of ['nobody', OWN, '']) {
    for (const args of [['new', '--title', 'x', '--tutor', id], ['tutor', dir, id]]) {
      const r = h.run(args);
      assert.notEqual(r.status, 0, args.join(' '));
      assert.equal(r.stdout, '');
      assert.match(r.stderr, FIVE);
    }
  }
  assert.deepEqual(
    [
      fs.readFileSync(path.join(dir, 'lesson.json'), 'utf8'), fs.readFileSync(preferences(h), 'utf8'),
      fs.readdirSync(path.join(h.home, 'lessons')).length,
    ],
    before,
  );
});

test('T34、T70 上次選的是自訂老師：不指定時用文老師，記住的預設不變；指定了才換', () => {
  const h = makeHome();
  const saved = `${JSON.stringify({ tutor: OWN })}\n`;
  fs.writeFileSync(preferences(h), saved);
  assert.equal(headOf(newLesson(h, '不指定')).tutor, 'steady');
  assert.equal(fs.readFileSync(preferences(h), 'utf8'), saved);
  assert.equal(h.run(['new', '--title', '指定', '--tutor', 'chef']).status, 0);
  assert.equal(headOf(newLesson(h, '下一堂')).tutor, 'chef');
});

test('T53 記住的老師編號不存在時用文老師', () => {
  const h = makeHome();
  for (const text of ['{"tutor":"nobody"}', '{"tutor":5}', '壞掉的']) {
    fs.writeFileSync(preferences(h), text);
    assert.equal(headOf(newLesson(h, 'x')).tutor, 'steady', text);
  }
});

test('T34 用自訂老師開的課由終端機接著上：白板頁顯示文老師，課程紀錄不變；明確換了才改', async () => {
  const h = makeHome();
  const dir = newLesson(h, '接著上');
  const file = path.join(dir, 'lesson.json');
  fs.writeFileSync(file, `${JSON.stringify({ ...headOf(dir), tutor: OWN }, null, 2)}\n`);
  const before = fs.readFileSync(file, 'utf8');
  const s = await startServer(h, dir);
  try {
    const shown = async () => (await request(new URL('lesson', s.url))).json.head.tutor;
    assert.equal(await shown(), 'steady');
    const page = (await request(s.url)).text;
    assert.ok(!page.includes(OWN), '白板頁拿不到自訂的編號');
    sendTurn(h, dir, [write('a', '<p>a</p>', 's', 'S'), choices()]);
    assert.equal(h.run(['say', dir, '繼續']).status, 0);
    assert.equal(fs.readFileSync(file, 'utf8'), before);
    const refused = await request(new URL('tutor', s.url), { method: 'POST', body: { tutor: OWN } });
    assert.equal(refused.status, 400);
    assert.equal(fs.readFileSync(file, 'utf8'), before);
    assert.equal(h.run(['tutor', dir, 'fixer']).status, 0);
    assert.equal(headOf(dir).tutor, 'fixer');
    assert.equal(await shown(), 'fixer');
  } finally {
    await s.stop();
  }
});

test('T70 --tone 記在課程裡，上課途中不變；換了老師就清掉', () => {
  const h = makeHome();
  const { dir } = JSON.parse(h.run(['new', '--title', '口吻', '--tone', '像說書人']).stdout);
  assert.equal(h.run(['plan', dir, '-'], { input: VALID_BLUEPRINT }).status, 0);
  sendTurn(h, dir, [write('a', '<p>a</p>', 's', 'S'), choices()]);
  h.run(['say', dir, '繼續']);
  assert.equal(headOf(dir).tone, '像說書人');
  // 換成同一位也算明確換了老師
  assert.equal(h.run(['tutor', dir, 'steady']).status, 0);
  assert.deepEqual([headOf(dir).tutor, headOf(dir).tone], ['steady', null]);
  assert.deepEqual(events(dir).at(-1).name, 'tutor_changed');
});

test('T53 格式不支援的課：每個子命令都說明、結束碼非 0、檔案不變', () => {
  const h = makeHome();
  const dir = newLesson(h, '別的格式');
  sendTurn(h, dir, [write('a', '<p>a</p>', 's', 'S'), choices()]);
  const { format, ...head } = headOf(dir);
  const everything = () => Object.fromEntries(fs.readdirSync(dir).sort().map((f) => [f, fs.readFileSync(path.join(dir, f), 'utf8')]));
  for (const other of [head, { ...head, format: format + 1 }, { ...head, format: '2' }]) {
    fs.writeFileSync(path.join(dir, 'lesson.json'), JSON.stringify(other));
    const before = everything();
    for (const args of [
      ['plan', dir, '-'], ['turn', dir, '-'], ['wait', dir, '--timeout', '1'], ['say', dir, '嗨'], ['tutor', dir, 'chef'], ['end', dir],
      ['export', dir], ['serve', dir], ['stop', dir],
    ]) {
      const label = `${args[0]}（format ${JSON.stringify(other.format)}）`;
      const r = h.run(args, { input: args[0] === 'plan' ? VALID_BLUEPRINT : '{"do":"say","words":"x"}\n' });
      assert.equal(r.status, 1, label);
      assert.equal(r.stdout, '', label);
      assert.equal(r.stderr, '這堂課的格式不支援\n', label);
      assert.deepEqual(everything(), before, label);
    }
  }
});

test('課程資料的根目錄只有本人打得開：新建的是，原本放寬的在開課時收緊；上一層與裡面的不動', () => {
  const h = makeHome();
  const mode = (dir) => fs.statSync(dir).mode & 0o777;
  const outer = path.join(h.home, '上一層');
  const root = path.join(outer, '課程');
  h.env.WHITEBOARD_TUTOR_HOME = root;
  const usual = 0o777 & ~process.umask();
  assert.equal(h.run(['new', '--title', '第一堂']).status, 0);
  assert.deepEqual([mode(root), mode(outer), mode(path.join(root, 'lessons'))], [0o700, usual, usual]);
  fs.chmodSync(root, 0o755);
  assert.equal(h.run(['new', '--title', '第二堂']).status, 0);
  assert.equal(mode(root), 0o700);
});
