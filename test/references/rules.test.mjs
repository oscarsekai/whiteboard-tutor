// 老師的規則：SKILL.md 與 references/ 寫齊了流程、教學與格式，範例過得了程式的檢查。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { PLAN_PARTS, skillDir } from '../helpers.mjs';
import { checkBlueprint } from '../../shared/board/blueprint.ts';
import { checkNextCommand, checkTurn } from '../../server/classroom/turn.ts';

const skillMd = () => fs.readFileSync(path.join(skillDir, 'SKILL.md'), 'utf8');

function mdFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.name === 'node_modules') return [];
    const p = path.join(dir, e.name);
    return e.isDirectory() ? mdFiles(p) : e.name.endsWith('.md') ? [p] : [];
  });
}

test('T43 SKILL.md 寫出完整流程與九個子命令', () => {
  const md = skillMd();
  for (const sub of ['new', 'plan', 'turn', 'wait', 'say', 'end', 'export', 'serve', 'stop']) {
    assert.match(md, new RegExp(`whiteboard\\.mjs ${sub}\\b`), `用到 ${sub}`);
  }
  assert.match(md, /在背景執行/);
  assert.match(md, /終端[^\n]*say/);
  assert.match(md, /end[^\n]*(收尾回合|--final)/);
  assert.ok(md.indexOf('turn <白板課資料夾> - --final') < md.indexOf('whiteboard.mjs export'), '收尾回合在 export 之前');
  assert.ok(md.indexOf('whiteboard.mjs export') < md.lastIndexOf('whiteboard.mjs stop'), 'export 在 stop 之前');
  assert.match(md, /上網查/);
  assert.match(md, /「查證來源」/);
});

test('T43 skill 的 .md 不提 AI 工具名、不提 player-template', () => {
  const banned = ['Claude', 'Codex', 'Gemini', 'Antigravity'];
  for (const file of [path.join(skillDir, 'SKILL.md'), ...mdFiles(path.join(skillDir, 'references'))]) {
    const text = fs.readFileSync(file, 'utf8');
    for (const word of banned) assert.doesNotMatch(text, new RegExp(`\\b${word}\\b`), `${path.relative(skillDir, file)} 含 ${word}`);
    assert.ok(!text.includes('player-template'), `${path.relative(skillDir, file)} 含 player-template`);
  }
  assert.ok(!fs.existsSync(path.join(skillDir, 'assets', 'player-template.html')));
});

test('T64 SKILL.md 與 whiteboard-dsl.md 寫出教學與格式規則', () => {
  const md = skillMd();
  const dsl = fs.readFileSync(path.join(skillDir, 'references', 'whiteboard-dsl.md'), 'utf8');
  for (const [label, text] of [['SKILL.md', md], ['whiteboard-dsl.md', dsl]]) {
    assert.match(text, /place:"recap"/, `${label}：今日重點的欄位`);
    assert.match(text, /今日重點/, `${label}：今日重點`);
    assert.match(text, /✓/, `${label}：講完打勾`);
    assert.match(text, /最多 5 個主要節點/, `${label}：密度規則`);
    assert.match(text, /18px/, `${label}：字至少 18px`);
    // R6 的「每塊最多 4 個短點、1–3 塊板書」已取代，新規則由 T82 檢查
    assert.doesNotMatch(text, /最多 4 個短點/, `${label}：拿掉每塊最多 4 個短點`);
    assert.match(text, /quiz[^\n]*(題目|選項)[^\n]*板書|板書[^\n]*(題目|選項)[^\n]*quiz/, `${label}：quiz 的題目與選項寫進板書`);
    assert.match(text, /`picture`/, `${label}：插圖`);
    assert.match(text, /describe[^\n]*(不寫畫風|畫風[^\n]*server)/, `${label}：describe 不寫畫風`);
  }
  assert.match(md, /不知道[^\n]*(提示|講解)/, 'SKILL.md：「不知道」先給提示或講解');
  assert.match(md, /GEMINI_API_KEY/, 'SKILL.md：key 的環境變數');
  assert.match(md, /~\/\.config\/whiteboard-tutor\/env/, 'SKILL.md：key 的設定檔');
});

test('T82 SKILL.md、whiteboard-dsl.md、blueprint-spec.md 寫出教學規則與沒有 key 的場景圖規則', () => {
  const md = skillMd();
  const dsl = fs.readFileSync(path.join(skillDir, 'references', 'whiteboard-dsl.md'), 'utf8');
  const bp = fs.readFileSync(path.join(skillDir, 'references', 'blueprint-spec.md'), 'utf8');
  for (const [label, text] of [['SKILL.md', md], ['whiteboard-dsl.md', dsl]]) {
    assert.doesNotMatch(text, /同一個 `?board`? 一路往下寫/, `${label}：不是整堂課只用一塊白板`);
    assert.match(text, /新的小主題[^\n]*新白板|新白板[^\n]*新的小主題/, `${label}：一個小主題一塊白板`);
    assert.match(text, /兩塊一排/, `${label}：白板在畫布上兩塊一排`);
    assert.match(text, /--part/, `${label}：文字先出、分兩段送`);
    // 取代原本的 2–3 塊、150–250 字
    assert.match(text, /100–160 字/, `${label}：板書厚度`);
    assert.match(text, /1–2 塊板書加題目/, `${label}：一般回合 1–2 塊板書加題目`);
    assert.match(text, /同一個畫面/, `${label}：放得進同一個畫面`);
    assert.match(text, /最多約 250 字/, `${label}：長回合上限`);
    assert.match(text, /中英對照/, `${label}：術語中英對照`);
    assert.match(text, /quiz[^\n]*(題目|選項)[^\n]*板書|板書[^\n]*(題目|選項)[^\n]*quiz/, `${label}：考題寫上板書`);
    assert.match(text, /每回合一張圖/, `${label}：每回合一張圖`);
    assert.match(text, /有 key[^\n]*`picture`/, `${label}：有 key 才用插圖`);
    // 照順序對表選圖，取代「比喻場景和整體架構流程優先用插圖」
    assert.match(text, /選哪一種圖/, `${label}：選圖的表`);
    assert.match(text, /第一個符合的就用/, `${label}：由上往下、第一個符合的就用`);
    assert.match(text, /全景圖[^\n]*`picture`/, `${label}：系統全景圖用插圖`);
    assert.doesNotMatch(text, /架構流程優先用/, `${label}：架構流程不再優先用插圖`);
    assert.match(text, /沒有 key[^\n]*場景[^\n]*`sketch`/, `${label}：沒有 key 用 sketch 畫場景`);
  }
  // 沒有 key 的場景圖規則（R14）
  assert.match(dsl, /場景圖[^\n]*不受[^\n]*5 個主要節點/, 'dsl：場景圖不受 5 個節點限制');
  assert.match(dsl, /標籤字至少 18px[^\n]*最多 6 個標籤|最多 6 個標籤[^\n]*18px/, 'dsl：標籤字至少 18px、最多 6 個標籤');
  for (const part of ['頭髮', '軀幹', '手', '腿', '領子', '袖子', '燈號', '分層', '淡彩']) assert.ok(dsl.includes(part), `dsl：場景圖畫法要點「${part}」`);
  assert.match(dsl, /不加水彩/, 'dsl：轉手繪線條、不加水彩效果');
  // SKILL.md 的其他規則
  assert.match(md, /臨場查證/, 'SKILL.md：臨場查證');
  assert.match(md, /查不到就說不確定/, 'SKILL.md：查不到不編');
  assert.match(md, /重送 `?plan`?[^\n]*查證來源/, 'SKILL.md：用到的來源補進教案');
  assert.match(md, /先在「完整解答」把答案[^\n]*算好/, 'SKILL.md：教案先算好解答');
  assert.match(md, /收尾回合[^\n]*先改寫今日重點[^\n]*打勾[^\n]*再寫重點整理/, 'SKILL.md：收尾順序');
  assert.match(md, /\| `material` \|/, 'SKILL.md：事件表有 material');
  assert.match(md, /material[\s\S]*PDF、圖片直接讀[\s\S]*網址自己打開讀/, 'SKILL.md：material 怎麼讀');
  assert.match(md, /illustration svg/, 'SKILL.md：serve 的插圖種類');
  assert.match(md, /回報[^\n]*白板網址[^\n]*插圖/, 'SKILL.md：回報網址時說插圖是哪一種');
  assert.match(md, /9 分對 6 分/, 'SKILL.md：提醒加 key');
  // blueprint-spec.md：八段教案，標題跟程式檢查的一樣、範例過得了檢查
  const example = /```markdown\n([\s\S]*?)```/.exec(bp)[1];
  assert.deepEqual(checkBlueprint(example), [], 'blueprint-spec：範例是合格的教案');
  for (const [i, title] of Object.keys(PLAN_PARTS).entries())
    assert.ok(bp.includes(`| ${i + 1} | \`## ${title}\``), `blueprint-spec：第 ${i + 1} 段「${title}」`);
  assert.match(bp, /假設/, 'blueprint-spec：題目設定的數字標明是假設');
  assert.match(bp, /都不能是空的。缺段、重複、空白[^\n]*退回/, 'blueprint-spec：寫出哪些情況不收');
});

test('whiteboard-dsl.md、interactive.md 的範例過得了程式的檢查，六種指令、四種圖都有範例', () => {
  const dsl = fs.readFileSync(path.join(skillDir, 'references', 'whiteboard-dsl.md'), 'utf8');
  const lesson = { history: [], events: [], hasBlueprint: true, hasImageKey: true };
  const lines = (text) => text.trim().split('\n').map((l) => JSON.parse(l));
  const whole = lines(/```jsonl\n([\s\S]*?)```/.exec(dsl)[1]);
  assert.deepEqual(checkTurn(lesson, whole, { final: false }), [], '整回合的範例');
  const singles = [...dsl.matchAll(/```json\n([\s\S]*?)```/g)].flatMap((m) => lines(m[1]));
  const history = whole.map((c, n) => ({ ...c, turn: 1, n, closing: false }));
  for (const c of singles) {
    // 單獨的範例沿用整回合範例裡的板書；那塊白板的標題以它自己寫的為準
    const before = history.filter((x) => c.do === 'mark' || (x.board !== c.board && x.id !== c.id));
    assert.deepEqual(
      checkNextCommand({ history: before, hasImageKey: true, turn: 2, closing: false }, c),
      [],
      JSON.stringify(c).slice(0, 80),
    );
  }
  const all = [...whole, ...singles];

  const interactive = fs.readFileSync(path.join(skillDir, 'references', 'interactive.md'), 'utf8');
  const block = (lang) => [...interactive.matchAll(new RegExp(`\`\`\`${lang}\\n([\\s\\S]*?)\`\`\``, 'g'))].at(-1)[1].trim();
  const play = { ...JSON.parse(block('json')), html: block('html'), svg: block('svg') };
  assert.deepEqual(checkNextCommand({ history: [], hasImageKey: false, turn: 1, closing: false }, play), [], 'interactive.md 的完整範例');
  assert.deepEqual([...new Set(all.map((c) => c.do))].sort(), ['ask', 'mark', 'note', 'rest', 'say', 'show']);
  assert.deepEqual([...new Set(all.filter((c) => c.do === 'show').map((c) => c.as))].sort(), ['picture', 'play', 'plot', 'sketch']);
});
