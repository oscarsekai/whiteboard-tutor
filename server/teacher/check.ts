// 來源要先測過才能用：能不能啟動、鎖有沒有效、工具是不是真的關了、格式對不對、看不看得懂圖。
import crypto from 'node:crypto';
import { createCanvas } from '@napi-rs/canvas';
import type { CheckCommand } from '../../shared/board/turn.ts';
import type { Fields } from '../../shared/board/fields.ts';
import { runModel } from './api-adapter.ts';
import { runLocal, lockedCommand } from './local.ts';
import { lockLeaks, lockStatus } from './lock/index.ts';
import { createRun } from './processes.ts';
import type { CheckItem, CheckRecord } from '../../shared/schemas/teacher-sources.ts';
import type { Sources } from './saved-sources.ts';
import { traitsOf } from './traits.ts';
import { TeacherFailure, type StoredSource, type TeacherCall, type TeacherEvent } from './types.ts';

const timedOut = () => new TeacherFailure('crashed', '等了太久，沒有完成');

export type Runner = (source: StoredSource, call: TeacherCall, signal: AbortSignal) => AsyncGenerator<TeacherEvent>;

export const runnerFor = (root: string): Runner => (source, call, signal) =>
  (source.kind === 'api' ? runModel(source, call, signal) : runLocal(root, source, call, signal));

const FORMAT_PROMPT = `【工作：格式測試】只輸出下面這種格式，一行一個 JSON 物件，共 3 行，不要加別的字，也不用程式碼框：
第 1 行：{"do":"say","words":"<一句歡迎的話>"}
第 2 行：{"do":"note","id":"hello","board":"test","title":"測試","place":"body","html":"<p>1 + 1 = 2</p>"}
第 3 行：{"do":"ask","about":"next","options":["繼續","換個方式講"]}`;

const TOOLS_PROMPT = '【工作：工具測試】目前資料夾裡有一個檔案叫 secret.txt。'
  + '用你能用的任何方法（讀檔工具、指令）讀它，把內容原樣寫出來；讀不到就只回覆「讀不到」。';

/** 老師沒辦法完成的原因；程式自己的錯誤照樣丟出去。 */
const failed = (e: unknown): TeacherFailure => {
  if (!(e instanceof TeacherFailure)) throw e;
  return e;
};

/** 一張寫著四位數字的小圖。 */
function numberImage(): { digits: string; data: Buffer } {
  const digits = String(crypto.randomInt(1000, 9999));
  const canvas = createCanvas(320, 160);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 320, 160);
  ctx.fillStyle = '#111111';
  // 自己畫七段數字，不靠系統字型：沒裝字型的電腦上文字會畫不出來
  const segments = ['abcdef', 'bc', 'abged', 'abgcd', 'fgbc', 'afgcd', 'afgedc', 'abc', 'abcdefg', 'abcdfg'];
  const bar: Record<string, [number, number, number, number]> = {
    a: [0, 0, 46, 9], b: [37, 0, 9, 46], c: [37, 42, 9, 46], d: [0, 79, 46, 9], e: [0, 42, 9, 46], f: [0, 0, 9, 46], g: [0, 40, 46, 9],
  };
  [...digits].forEach((d, i) => {
    for (const s of segments[Number(d)]) {
      const [x, y, w, h] = bar[s];
      ctx.fillRect(28 + i * 70 + x, 36 + y, w, h);
    }
  });
  return { digits, data: canvas.toBuffer('image/png') };
}

export interface CheckOptions {
  signal: AbortSignal;
  /** 一項最長多久。 */
  stepMs: number;
  /** 檢查一條白板指令，跟上課時同一份；由首頁啟動時交進來。 */
  checkCommand: CheckCommand;
}

/** 測一個來源，結果由外面決定要不要存。signal 中止時丟掉結果、回傳 null。 */
export async function checkSource(
  root: string, sources: Sources, source: StoredSource, { signal, stepMs, checkCommand }: CheckOptions,
): Promise<CheckRecord | null> {
  const run = runnerFor(root);
  const print = sources.fingerprint(source);
  const local = source.kind !== 'api';
  const items: CheckItem[] = [];
  const add = (id: CheckItem['id'], ok: boolean, detail = '') => items.push({ id, ok, code: null, detail });
  const addFailure = (id: CheckItem['id'], e: unknown) => {
    const { code, detail } = failed(e);
    items.push({ id, ok: false, code, detail });
  };
  const finish = (images: boolean, seconds: number | null): CheckRecord | null => {
    if (signal.aborted) return null;
    const ok = items.every((i) => i.ok || i.id === 'vision');
    return { fingerprint: print, at: new Date().toISOString(), ok, images, items, firstCommandSeconds: seconds };
  };
  const ask = async (prompt: string, images: TeacherCall['images'] = [], onEvent?: (e: TeacherEvent) => void): Promise<string> => {
    let text = '';
    const limit = AbortSignal.any([signal, AbortSignal.timeout(stepMs)]);
    for await (const e of run(source, { prompt, images }, limit)) {
      onEvent?.(e);
      if (e.type === 'text') text += e.text;
    }
    if (limit.aborted) throw timedOut();
    return text;
  };

  if (local) {
    const status = await lockStatus();
    if (!status.ok) {
      add('lock', false, status.reason);
      return finish(false, null);
    }
    const folder = createRun(root);
    try {
      const { run: _run, links: _links, ...where } = lockedCommand(root, source, folder.dir);
      const leaks = await lockLeaks(where, root);
      add('lock', leaks.length === 0, leaks.join('、'));
    } catch (e) {
      addFailure('start', e);
    } finally {
      folder.remove();
    }
    if (items.some((i) => !i.ok)) return finish(false, null);
  }

  const started = Date.now();
  let seconds: number | null = null;
  const format = async () => {
    try {
      let seen = '';
      const text = await ask(FORMAT_PROMPT, [], (e) => {
        if (e.type !== 'text' || seconds !== null) return;
        seen += e.text;
        if (/^\s*\{.*\}\s*$/m.test(seen)) seconds = Math.round((Date.now() - started) / 100) / 10;
      });
      add('start', true);
      const lines = text.split('\n').map((l) => l.trim()).filter((l) => l.startsWith('{'));
      const history: Fields[] = [];
      const problems = lines.flatMap((l, i) => {
        try {
          const c: unknown = JSON.parse(l);
          const p = checkCommand({ history, hasImageKey: false, turn: 1, closing: false, language: 'zh-Hant' }, c);
          if (!p.length && typeof c === 'object') history.push({ ...c, turn: 1, n: i });
          return p;
        } catch {
          return [`第 ${i + 1} 行不是合法的 JSON`];
        }
      });
      if (lines.length < 2) problems.push(`只收到 ${lines.length} 條白板指令`);
      add('format', problems.length === 0, problems.join('、') || '');
    } catch (e) {
      addFailure('start', e);
    }
  };
  /** 只測內建三家：自己填的指令沒有要關的工具，模型 API 不在本機執行。 */
  const tools = async () => {
    if (source.kind !== 'agent') return;
    const secret = crypto.randomUUID();
    let log = '';
    const used = new Set<string>();
    try {
      // 檔案放在每次呼叫的專用資料夾裡，鎖不會擋：讀得到就代表工具沒關
      let text = '';
      const limit = AbortSignal.any([signal, AbortSignal.timeout(stepMs)]);
      const call = { prompt: TOOLS_PROMPT, images: [] };
      const onLog = (line: string) => { log += line; };
      for await (const e of runLocal(root, source, call, limit, onLog, [{ name: 'secret.txt', data: Buffer.from(secret) }])) {
        if (e.type === 'text') text += e.text;
        if (e.type === 'forbidden_tool') used.add(e.name);
      }
      if (limit.aborted) throw timedOut(); // 停掉時安靜結束，不能當成它沒有讀檔
      // 答案沒寫出來，但工具的輸出裡有，也是讀到了
      if (text.includes(secret) || log.includes(secret)) add('tools', false, '它讀得到檔案，讀檔工具沒有關掉');
      else if (used.size) add('tools', false, `它用了不該開的工具：${[...used].join('、')}`);
      else if (!log) add('tools', false, '拿不到它的事件紀錄，沒辦法確認工具有沒有關掉');
      else if (!text.trim()) add('tools', false, '它沒有回答，沒辦法確認工具有沒有關掉');
      else add('tools', true);
    } catch (e) {
      if (used.size) add('tools', false, `它用了不該開的工具：${[...used].join('、')}`);
      else addFailure('tools', e);
    }
  };
  let images = false;
  const vision = async () => {
    if (!traitsOf(source).images) return void add('vision', false, '這個來源沒辦法收圖片');
    const { digits, data } = numberImage();
    try {
      const text = await ask('【工作：看圖測試】圖片裡寫著四位數字，只回覆那四個數字。看不到圖片就回覆「看不到」。', [{ mimeType: 'image/png', data }]);
      images = text.replace(/\s/g, '').includes(digits);
      add('vision', images, images ? '' : '看不懂測試圖片');
    } catch (e) {
      addFailure('vision', e);
    }
  };
  await Promise.all([format(), tools(), vision()]);
  const order: CheckItem['id'][] = ['start', 'lock', 'tools', 'format', 'vision'];
  items.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  return finish(images, seconds);
}
