// 一堂課的檔案怎麼讀、怎麼加。寫入都經過 writes.ts：它先拿到寫入鎖，再把 LessonWriter 交給要寫的人。
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { checkBlueprint } from '../../shared/board/blueprint.ts';
import { latestTurn } from '../../shared/board/history.ts';
import { lessonLanguage } from '../../shared/rules.ts';
import { savedHead, type SavedHead } from '../../shared/schemas/lesson.ts';
import { savedCommand, savedEvent, type BoardCommand, type LessonEvent } from '../../shared/schemas/records.ts';
import { assertFits, BrokenFile, readSaved, writeFileAtomic } from '../files/index.ts';
import { LessonError, UnsupportedLesson } from './errors.ts';
import { FILES } from './names.ts';

/** 這一版寫的、也讀得懂的課程格式。 */
export const FORMAT = 2;

export function readLessonHead(dir: string): SavedHead {
  const file = path.join(dir, FILES.lesson);
  const head = readSaved<unknown>(file, JSON.parse);
  if (!head) throw new BrokenFile(file, '檔案不見了，或是空的');
  if (typeof head !== 'object' || !('format' in head) || head.format !== FORMAT) throw new UnsupportedLesson();
  try {
    assertFits(savedHead, head);
  } catch (e) {
    throw new BrokenFile(file, e);
  }
  return head;
}

/** 確認是這一版讀得懂的白板課資料夾，回傳絕對路徑。 */
export function lessonDir(dir: string | undefined): string {
  if (!dir) throw new LessonError('缺少白板課資料夾');
  const abs = path.resolve(dir);
  if (!fs.existsSync(path.join(abs, FILES.lesson))) throw new LessonError(`不是白板課資料夾（找不到 lesson.json）：${dir}`);
  readLessonHead(abs);
  return abs;
}

/** 完整的教案，老師用的；給學習者看的是 learnerBlueprint。還沒寫好時 null。 */
export function readBlueprint(dir: string): string | null {
  const file = path.join(dir, FILES.blueprint);
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
}

/** 有一筆不對就整個檔讀不出來，不略過：默默少了內容更難發現。 */
export function parseRecords<T>(schema: z.ZodType<T>, text: string): T[] {
  const rows: unknown = text.split('\n').filter(Boolean).map((l) => JSON.parse(l));
  assertFits(z.array(schema), rows);
  return rows;
}
/** 只讀以換行結尾的完整行，寫到一半的最後一行不算。 */
const readRecords = <T>(file: string, schema: z.ZodType<T>): T[] =>
  readSaved(file, (text) => parseRecords(schema, text.slice(0, Math.max(0, text.lastIndexOf('\n'))))) ?? [];

export const readEvents = (dir: string): LessonEvent[] => readRecords(path.join(dir, FILES.events), savedEvent);
export const readCommands = (dir: string): BoardCommand[] => readRecords(path.join(dir, FILES.commands), savedCommand);

/** 在後面加幾行。上次寫到一半被關掉留下的半行先截掉，不然接在它後面會變成一行壞掉的。 */
function appendRecords(file: string, items: object[]): void {
  const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  if (text && !text.endsWith('\n')) writeFileAtomic(file, text.slice(0, text.lastIndexOf('\n') + 1));
  fs.appendFileSync(file, items.map((item) => `${JSON.stringify(item)}\n`).join(''));
}

/** 拿到寫入鎖之後才拿得到，用來改這堂課的檔案。 */
export interface LessonWriter {
  /** 記一筆事件，配發 seq、timestamp、turn。 */
  event<F extends { name: string }>(fields: F): LessonEvent & F;
  /** 在最後面加幾條白板指令；呼叫的人先檢查過。 */
  commands(list: BoardCommand[]): void;
  /** 換掉教案。不合格就丟錯，原檔不變。 */
  blueprint(text: string): void;
  /** 改課程資料的幾個欄位，其他照舊。 */
  head(change: { title?: string; tutor?: string; tone?: null }): void;
}

export const writerFor = (dir: string): LessonWriter => ({
  event(fields) {
    const seq = (readEvents(dir).at(-1)?.seq ?? 0) + 1;
    const event = { seq, timestamp: new Date().toISOString(), turn: latestTurn(readCommands(dir)), ...fields };
    appendRecords(path.join(dir, FILES.events), [event]);
    return event;
  },
  commands: (list) => appendRecords(path.join(dir, FILES.commands), list),
  blueprint(text) {
    const problems = checkBlueprint(text, lessonLanguage(readLessonHead(dir)));
    if (problems.length) throw new LessonError(`教案不合格：\n- ${problems.join('\n- ')}`);
    writeFileAtomic(path.join(dir, FILES.blueprint), text);
  },
  head: (change) => writeFileAtomic(path.join(dir, FILES.lesson), `${JSON.stringify({ ...readLessonHead(dir), ...change }, null, 2)}\n`),
});
