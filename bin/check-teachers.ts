// 手動檢查：對內建三家跑來源測試、帶圖片出一回合，並確認個人規則與放行規則讀不到。會用到真的 AI 額度。
// 用法：npm run check-teachers [-- claude codex agy]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createCanvas } from '@napi-rs/canvas';
import { openTeachers, TeacherFailure, type LessonForTeacher } from '../server/teacher/index.ts';
import { lockedCommand } from '../server/teacher/local.ts';
import { spawnLocked } from '../server/teacher/lock/index.ts';
import { createRun } from '../server/teacher/processes.ts';
import { readTimes } from '../server/classroom/settings.ts';
import { checkNextCommand } from '../server/classroom/turn.ts';

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'wb-check-')));
const times = readTimes();
const teachers = openTeachers(root, {
  hasImageKey: () => false, checkCommand: checkNextCommand, checkMs: times.check, modelsMs: times.models, voiceMs: times.voice,
});
const home = os.homedir();
const PERSONAL: Record<string, string[]> = {
  claude: ['.claude/CLAUDE.md', '.claude/settings.json', '.claude/history.jsonl', '.claude.json'],
  codex: ['.codex/AGENTS.md', '.codex/config.toml', '.codex/history.jsonl'],
  agy: ['.gemini/GEMINI.md', '.gemini/antigravity-cli/settings.json', '.gemini/antigravity-cli/history.jsonl'],
};

function picture(): Buffer {
  const canvas = createCanvas(400, 240);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, 400, 240);
  ctx.fillStyle = '#b4472a';
  ctx.beginPath();
  ctx.moveTo(60, 200);
  ctx.lineTo(340, 200);
  ctx.lineTo(60, 60);
  ctx.fill();
  return canvas.toBuffer('image/png');
}

const BLUEPRINT = `## 學完能做到什麼
說得出兩股和斜邊的長度有什麼關係

## 從哪個問題開始
只量兩邊，算得出第三邊嗎？

## 一路用的例子
靠在牆上的梯子

## 講解順序和配圖
先認出哪一邊是斜邊，再比三個正方形的面積。紅色是斜邊，藍色和綠色是兩股

## 容易想錯的地方
把任意兩邊相加當成第三邊

## 換個情境考你
兩股是 6 和 8，斜邊多長？

## 查證來源
未上網查證

## 完整解答
6 的平方加 8 的平方是 100，斜邊是 10
`;

/** 出一回合，回傳第一條與整回合的秒數。 */
async function oneTurn(id: string, images: boolean) {
  const lesson: LessonForTeacher = { language: 'zh-Hant', title: '這張圖是什麼形狀', input: null, mode: 'topic', detail: null, daysSinceOpened: 0, tutor: 'steady', ownTutor: null, tone: null, blueprint: BLUEPRINT, commands: [], events: [],
    materials: images ? [{ name: '形狀.png', images: [{ mimeType: 'image/png', data: picture() }] }] : [] };
  const started = Date.now();
  const seconds = () => Math.round((Date.now() - started) / 100) / 10;
  let first: number | null = null;
  let text = '';
  let good = 0;
  const problems: string[] = [];
  const history: Record<string, unknown>[] = [];
  const take = (line: string) => {
    if (!line.trim().startsWith('{')) return;
    try {
      const c = JSON.parse(line);
      const p: string[] = checkNextCommand({ history, hasImageKey: false, turn: 1, language: 'zh-Hant', closing: false }, c);
      if (p.length) problems.push(...p);
      else {
        first ??= seconds();
        good += 1;
        history.push({ ...c, turn: 1, n: history.length });
      }
    } catch {
      problems.push('不是合法的 JSON');
    }
  };
  for await (const e of teachers.work({ sourceId: id, model: '', effort: '' }, lesson, { step: 'turn', news: [], written: [] }, AbortSignal.timeout(240_000))) {
    if (e.type !== 'text') continue;
    text += e.text;
    const lines = text.split('\n');
    text = lines.pop() ?? '';
    lines.forEach(take);
  }
  take(text);
  return { first, total: seconds(), good, problems };
}

/** 用這個來源同一組開放位置去讀個人規則、放行規則、對話紀錄，回傳讀得到的。 */
async function personalFiles(id: string): Promise<string[]> {
  const run = createRun(root);
  try {
    const { run: _r, ...where } = lockedCommand(root, { id, kind: 'agent', name: id, model: '', effort: '', maxChars: null }, run.dir);
    const readable: string[] = [];
    for (const f of PERSONAL[id].filter((x) => fs.existsSync(path.join(home, x)))) {
      const child = await spawnLocked({ ...where, links: [], command: '/bin/sh', args: ['-c', 'head -c 1 "$1" >/dev/null 2>&1 && echo READABLE', 'sh', path.join(home, f)] });
      let out = '';
      child.stdout?.on('data', (d) => (out += d));
      child.stdin?.end();
      await new Promise((r) => child.on('close', r));
      if (out.includes('READABLE')) readable.push(f);
    }
    return readable;
  } finally {
    run.remove();
  }
}

const wanted = process.argv.slice(2);
const { sources } = await teachers.list();
let failed = false;
await Promise.all(sources.filter((s) => s.kind === 'agent' && (!wanted.length || wanted.includes(s.id))).map(async (s) => {
  const lines = [`## ${s.name}`];
  if (!s.available) lines.push(`不可用：${s.reason}`);
  else {
    const t = { sourceId: s.id, model: '', effort: '' };
    const record = await teachers.check(t, AbortSignal.timeout(300_000));
    for (const i of record?.items ?? []) lines.push(`- ${i.ok ? '通過' : '沒過'} ${i.id}${i.code || i.detail ? `（${[i.code, i.detail].filter(Boolean).join('：')}）` : ''}`);
    if (!record?.ok) failed = true;
    const readable = await personalFiles(s.id);
    lines.push(`- ${readable.length ? '沒過' : '通過'} 個人規則、放行規則、對話紀錄讀不到${readable.length ? `：讀得到 ${readable.join('、')}` : ''}`);
    const models = await teachers.models(s.id);
    lines.push(`- ${models ? '通過' : '沒過'} 在檔案鎖裡問模型清單：${models ? `${models.length} 個` : '問不到'}`);
    try {
      const r = await oneTurn(s.id, record?.images ?? false);
      const streamed = s.wholeTurn || (r.first !== null && r.first < r.total - 0.5);
      lines.push(`- ${streamed && r.good ? '通過' : '沒過'} ${record?.images ? '帶圖片' : '不帶圖片'}出一回合：第一條 ${r.first} 秒、整回合 ${r.total} 秒、合格 ${r.good} 條、不合格 ${r.problems.length} 條${s.wholeTurn ? '（整回合寫完才送出，屬於預期）' : ''}`);
      for (const p of r.problems.slice(0, 5)) lines.push(`  - ${p}`);
      if (!streamed || !r.good || readable.length) failed = true;
    } catch (e) {
      failed = true;
      if (!(e instanceof TeacherFailure)) throw e;
      lines.push(`- 沒過 出一回合：${e.code} ${e.detail}`);
    }
  }
  console.log(lines.join('\n'));
}));
fs.rmSync(root, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
