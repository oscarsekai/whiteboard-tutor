// 白板指令紀錄（commands.jsonl）與事件（events.jsonl）讀回來時的檢查。不認得的欄位放行。
// 老師新送來的指令不在這裡檢查：錯誤文字要送回去讓 AI 照著改，規則在 shared/board。
import { z } from 'zod';

const optionalText = z.string().optional();
const placed = { id: z.string(), board: z.string(), title: optionalText };
/** 送出時的檢查先轉成文字才比對，所以寫成 `["marker"]` 也收得下，讀回來也要收。 */
const markWith = z.union([z.string(), z.array(z.string())]);
/** 每一種指令自己的欄位。圖自己的欄位（svg、plot、walk 這些）歸那種圖管，這裡放行。 */
const fieldsByKind = new Map<string, z.ZodType>([
  ['say', z.looseObject({ words: z.string() })],
  ['note', z.looseObject({ ...placed, place: z.string(), html: z.string() })],
  ['show', z.looseObject({ ...placed, as: z.string(), caption: optionalText })],
  ['mark', z.looseObject({ on: z.string(), words: z.string(), with: markWith, color: z.string() })],
  ['rest', z.looseObject({ seconds: z.number() })],
  ['ask', z.looseObject({ about: z.string(), options: z.array(z.string()), task: optionalText })],
]);

/** 存檔裡的一條白板指令：turn 是第幾回合，n 是回合內第幾條（從 0 開始），closing 是不是收尾回合。不認得的指令放行，播放器會跳過。 */
export const savedCommand = z.looseObject({
  do: z.string(), turn: z.number().int(), n: z.number().int(), closing: z.boolean().optional(),
}).check(({ value, issues }) => {
  const problem = fieldsByKind.get(value.do)?.safeParse(value).error;
  for (const { path, message } of problem?.issues ?? []) issues.push({ code: 'custom', input: value, path, message });
});
/** 存下來的一條白板指令，型別從上面的格式產生。 */
export type BoardCommand = z.infer<typeof savedCommand>;

/** 點白板的哪一塊發問；excerpt 是點到的那段字，圖是它的說明。 */
const savedTarget = z.looseObject({ board: z.string(), id: z.string(), excerpt: z.string() });
/** 學習者上課中附上的教材；path 是終端機那邊存在課程資料夾裡的原檔。 */
const importedMaterial = z.looseObject({ kind: z.string(), name: optionalText, url: optionalText, path: optionalText });

/** 一筆事件：seq 從 1 開始連續編號，turn 是發生時最新的回合。 */
export const savedEvent = z.looseObject({
  seq: z.number().int(), timestamp: z.string(), turn: z.number().int(), name: z.string(),
  /** 下面這些只有學習者說話（learner_said）才有。 */
  type: optionalText, text: optionalText,
  /** 回答的是哪一回合。 */
  forTurn: z.number().optional(),
  optionIndex: z.number().optional(),
  target: savedTarget.optional(),
  material: importedMaterial.optional(),
}).refine((e) => e.name !== 'learner_said' || (e.type !== undefined && e.text !== undefined), '學習者說的話要有 type 與 text');
/** 存下來的一筆事件，型別從上面的格式產生。 */
export type LessonEvent = z.infer<typeof savedEvent>;
