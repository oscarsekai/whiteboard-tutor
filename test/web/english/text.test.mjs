// 英文介面的文字：每一條都沒有漢字；網頁與播放器的程式裡沒有漏在外面的中文；server 的說明換得成英文。
import '../../web-modules.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import {
  DONT_KNOW,
  materialFileProblem,
  materialUrlProblem,
  QUICK_REPLIES,
  TUTORS,
  TUTORS_EN,
  tutorIn,
  WRITE_DEFAULT,
} from '../../../shared/rules.ts';
import { frameWords, lessonWords } from '../../../player/texts.ts';
import { skillDir, tempDir } from '../../helpers.mjs';

const { en } = await import('../../../web/src/shared/text/en/index.ts');
const { zh } = await import('../../../web/src/shared/text/zh/index.ts');
const { SERVER_TEXTS, serverName, serverText } = await import('../../../web/src/shared/domain/serverText/index.ts');
const { dayName } = await import('../../../web/src/features/home/domain/dayName/index.ts');
const HAN = /\p{Script=Han}/u;

/** 每一條文字與它的位置；函式用英文的參數呼叫。 */
function leaves(value, at = '') {
  if (typeof value === 'string') return [[at, value]];
  if (value === null) return [];
  if (typeof value === 'function') {
    if (at.endsWith('.date')) return leaves(value(new Date(2026, 0, 5), true), at);
    const args =
      /list|behind|failed$/i.test(at) && !/checkResult|importProblem|send|press|frame|testFailed|seenFailed/.test(at)
        ? [['One', 'Two']]
        : /blocked/.test(at)
          ? ['One', ['Two']]
          : ['One', 'two', 'chars'];
    return leaves(value(...args), at);
  }
  return Object.entries(value).flatMap(([k, v]) => leaves(v, `${at}.${k}`));
}

test('英文版 T3 網頁、播放器與共用規則的英文，沒有一條有漢字，也沒有空的', () => {
  const all = [
    ...leaves(en, 'web'),
    ...leaves(lessonWords('en'), 'player'),
    ...leaves(frameWords('en'), 'frame'),
    ...leaves(
      [
        QUICK_REPLIES.en,
        DONT_KNOW.en,
        WRITE_DEFAULT.en,
        TUTORS_EN,
        materialFileProblem('a.zip', 1, 'en'),
        materialFileProblem('a.pdf', 1e9, 'en'),
        materialUrlProblem('x', 'en'),
        materialUrlProblem('http://', 'en'),
      ],
      'shared',
    ),
  ];
  assert.ok(all.length > 400);
  assert.deepEqual(all.filter(([, text]) => HAN.test(text)), []);
  // 中文沒有前後文字的那幾格（例如標題的第一段）英文也可以是空的
  assert.deepEqual(all.filter(([at, text]) => !text.trim() && !/title/.test(at)), []);
  assert.deepEqual(TUTORS.map((t) => t.id), Object.keys(TUTORS_EN));
});

/** 網頁與播放器的程式（含子資料夾）裡，直接寫在文字檔以外的中文。root 是專案資料夾。 */
function strayChinese(root) {
  const allowed = [
    'shared/domain/serverText/index.ts',
    'home/components/languageSwitch/index.tsx',
    'player/texts.ts',
    'boards/terminal/texts.ts',
  ];
  const files = [path.join('web', 'src'), 'player']
    .flatMap((dir) => fs.readdirSync(path.join(root, dir), { recursive: true }).map((f) => path.join(dir, f)))
    .filter((f) => /\.(tsx?|js)$/.test(f) && !f.includes('shared/text/zh/') && !allowed.some((a) => f.endsWith(a)));
  const found = files.flatMap((file) => {
    const code = fs
      .readFileSync(path.join(root, file), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '')
      .replace(/\s\/\/ .*$/gm, '');
    return code.split('\n').filter((l) => HAN.test(l)).map((l) => `${file}：${l.trim()}`);
  });
  // 這幾個是跟 server 的說明比對、斷句用的，或只寫在 console，不會顯示
  return { files, found: found.filter((l) => !/includes\('沒有安裝'\)|請你\|換你|console\.warn|拿不到字型/.test(l)) };
}

test('英文版 T3 網頁與播放器的程式裡，沒有直接寫在文字檔以外的中文', () => {
  const { files, found } = strayChinese(skillDir);
  assert.ok(files.length > 60);
  assert.deepEqual(found, []);
});

test('子資料夾裡直接寫的中文也找得到：播放器的一層、圖的畫法、網頁的元件', () => {
  const root = tempDir();
  const plant = (file, code) => {
    fs.mkdirSync(path.join(root, path.dirname(file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), code);
  };
  plant('player/view/a.ts', "// 註解可以寫中文\nexport const a = '放大';\n");
  plant('player/figures/plot/b.ts', "export const b = `座標`;\n");
  plant('player/texts.ts', "export const ok = '文字檔可以';\n");
  plant('web/src/features/x/c.tsx', "export const C = () => <b>按鈕</b>;\n");
  const found = strayChinese(root).found.map((l) => l.split('：')[0]).sort();
  assert.deepEqual(found, ['player/figures/plot/b.ts', 'player/view/a.ts', 'web/src/features/x/c.tsx']);
});

test('英文版：server 的說明換成英文；不認得的中文不顯示，學習者取的名字與沒有中文的照原樣', () => {
  const server = ['server', 'shared']
    .flatMap((dir) => fs.readdirSync(path.join(skillDir, dir), { recursive: true }).map((f) => path.join(skillDir, dir, f)))
    .filter((f) => /\.(ts|mjs)$/.test(f)).map((f) => fs.readFileSync(f, 'utf8')).join('\n');
  for (const [chinese, english] of SERVER_TEXTS) {
    assert.ok(server.includes(chinese.trim()), `server 還是這樣寫：${chinese}`);
    assert.ok(english && !HAN.test(english), english);
    assert.ok(!HAN.test(serverText(chinese, 'en')) && serverText(chinese, 'en'), chinese);
    assert.equal(serverText(chinese, 'zh-Hant'), chinese);
  }
  assert.equal(
    serverText('沒通過「檔案鎖有效」：讀得到沒開放的檔案、連得到這台電腦的網路服務', 'en'),
    'Didn’t pass “File lock works”: It can read files that aren’t open to it\nIt can reach network services on this computer',
  );
  const own = '不能開放白板家教自己的資料夾，裡面的和包含它的也不行';
  assert.ok(server.includes(own));
  assert.equal(
    serverText(`沒通過「啟動得了、連得上」：開放的資料夾 /tmp/甲：${own}`, 'en'),
    `Didn’t pass “${en.teachers.checks.start}”: Open folder /tmp/甲: ` +
      `you can’t open the Whiteboard Tutor folder, anything inside it, or a folder that contains it`,
  );
  assert.equal(serverText('Error: 401\n奇怪的中文訊息', 'en'), 'Error: 401');
  assert.equal(serverName('自己填的指令', 'en'), 'My command');
  assert.equal(serverName('家裡的模型', 'en'), '家裡的模型');
});

test('英文版：日期與數量照語言寫，單複數要對；自訂老師的名字不翻譯', () => {
  const now = new Date(2026, 11, 29, 12);
  const at = (days) => new Date(2026, 11, 29 - days, 12);
  assert.deepEqual(
    [0, 1, 3, 20, 400].map((d) => dayName(at(d), now, en)),
    ['Today', 'Yesterday', '3 days ago', 'Dec 9', 'Nov 24, 2025'],
  );
  assert.deepEqual(
    [0, 1, 3, 20, 400].map((d) => dayName(at(d), now, zh)),
    ['今天', '昨天', '3 天前', '12 月 9 日', '2025 年 11 月 24 日'],
  );
  assert.deepEqual(
    [en.home.minutes(1), en.home.minutes(12), en.lesson.waited(1).trim(), en.home.unreadable(1)],
    ['1 minute', '12 minutes', '1 second so far.', '1 lesson can’t be read.'],
  );
  const mine = { id: 'my-1', name: '阿嬤', style: '自訂', line: '你看喔', mine: true };
  assert.deepEqual(tutorIn(mine, 'en'), { ...mine, style: 'Your own' });
  assert.equal(tutorIn(TUTORS[0], 'en').name, 'Professor Wen');
  assert.equal(tutorIn(TUTORS[0], 'zh-Hant'), TUTORS[0]);
});

test('英文版：GLOSSARY.md 對照表裡加引號的英文，跟畫面上實際的字一樣；畫面上的老師不寫成 tutor', () => {
  const quoted = fs
    .readFileSync(path.join(skillDir, 'GLOSSARY.md'), 'utf8')
    .split('\n')
    .filter((l) => l.startsWith('|'))
    .flatMap((l) => [...l.matchAll(/"([^"]+)"/g)].map((m) => m[1]));
  const shown = [
    ...leaves(en),
    ...leaves(lessonWords('en')),
    ...leaves(frameWords('en')),
    ...leaves(TUTORS.map((t) => tutorIn(t, 'en'))),
    ['', tutorIn({ mine: true }, 'en').style],
  ].map(([, text]) => text);
  assert.ok(quoted.length > 20);
  assert.deepEqual(quoted.filter((q) => !shown.some((text) => text.includes(q))), []);
  assert.deepEqual(shown.filter((text) => /tutor/i.test(text.replaceAll('Whiteboard Tutor', ''))), []);
});
