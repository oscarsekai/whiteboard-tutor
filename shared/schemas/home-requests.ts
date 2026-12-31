// 首頁收到的請求，進門先驗證；以及首頁自己問另一個首頁時的回應。
import { z } from 'zod';
import { followUp, LESSON_MODES } from '../goals.ts';
import { DEFAULT_LANGUAGE, LANGUAGES, MESSAGE_MAX, nonEmpty } from '../rules.ts';
import { sourceInput } from './teacher-sources.ts';
import { tutorHow, tutorInput, tutorName } from './tutors.ts';

/** 點白板的哪一塊發問；excerpt 是點到的那段字，圖是它的說明。三個都要有內容，也不收別的欄位。 */
const filled = z.string().max(MESSAGE_MAX).refine(nonEmpty);
const target = z.strictObject({ board: filled, id: filled, excerpt: filled });
/** 點了白板的哪一塊，型別從上面的格式產生。 */
export type Target = z.infer<typeof target>;

const clientId = z.string().max(100).optional();
/** 學習者在白板頁做的事。forTurn：從請學習者寫的框送出時，回答的是哪一回合。 */
const learnerEvent = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('answer'), turn: z.number().int(), optionIndex: z.number().int().min(0).optional(),
    dontKnow: z.boolean().optional(), clientId,
  }),
  z.object({
    kind: z.literal('ask'), type: z.enum(['chat', 'quick', 'item', 'interactive']), text: z.string().trim().min(1).max(MESSAGE_MAX),
    target: target.optional(), values: z.looseObject({}).optional(), state: z.string().optional(),
    forTurn: z.number().int().optional(), clientId,
  }),
  z.object({ kind: z.enum(['end', 'retry', 'wait', 'reopen']) }),
]);
/** 學習者做的一件事，型別從上面的格式產生。 */
export type LearnerEvent = z.infer<typeof learnerEvent>;

/** 知道老師讀不到從終端機收下的一些教材，還是要繼續。 */
const confirming = z.object({ confirmed: z.boolean().default(false) });
const importing = {
  ...confirming.shape, lessonId: z.string().optional(), text: z.string().max(MESSAGE_MAX).optional(), forTurn: z.number().int().optional(),
};
/**
 * 附上一份教材：檔案的內容（base64）或網址。給 lessonId 是上課中匯入，text 是一起說的話，forTurn 同發問。
 * 帶了別的欄位（例如電腦上的路徑）就不收。
 */
const newMaterial = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('file'), name: z.string().min(1).max(500), data: z.string(), ...importing }),
  z.strictObject({ kind: z.literal('url'), url: z.string().max(4000), ...importing }),
]);
/** 要附的教材；網頁送出前的樣子，有預設值的可以不給。 */
export type NewMaterial = z.input<typeof newMaterial>;

const language = z.enum(LANGUAGES);

/** 選哪個模型、想多深。 */
const choice = { model: z.string().trim().max(200).optional(), effort: z.string().trim().max(20).optional() };
/** 換老師時選的；沒給的照那個來源在老師設定裡的值。 */
const teacherChoice = z.object({ sourceId: z.string(), ...choice });
/** 換老師時選的，型別從上面的格式產生。 */
export type TeacherChoice = z.infer<typeof teacherChoice>;

/** 每一支 API 收的內容。 */
export const inputs = {
  material: newMaterial,
  enter: z.object({ at: z.number(), proof: z.string() }),
  newLesson: z.object({
    topic: z.string().max(20_000), mode: z.enum(LESSON_MODES), detail: z.string().optional(), tutor: z.string().nullable().default(null),
    materialIds: z.array(z.string()).max(50).default([]), language: language.default(DEFAULT_LANGUAGE),
  }).refine((o) => o.detail === undefined || followUp(o.mode, o.detail) !== null),
  event: learnerEvent.and(confirming),
  seen: z.object({ seen: z.number().int().min(0) }),
  lesson: z.union([
    z.strictObject({ title: z.string().max(1000) }),
    z.strictObject({ tutor: z.string() }),
    z.strictObject({ teacher: teacherChoice, confirmed: z.boolean().default(false) }),
  ]),
  deleted: z.object({ deletedAt: z.string() }),
  /** 只改有給的那一項；兩項都沒給就不收。 */
  preferences: z.object({ tutor: z.string().optional(), language: language.optional() })
    .refine((o) => o.tutor !== undefined || o.language !== undefined),
  /** formId：表單打開時產生，重送同一張表單才不會多一位。 */
  newTutor: tutorInput.extend({ formId: z.string().min(1).max(100) }),
  tutor: tutorInput,
  tryTutor: z.strictObject({
    name: z.union([tutorName, z.string().trim().length(0)]).default(''), how: tutorHow, lessonId: z.string().optional(),
    language: language.default(DEFAULT_LANGUAGE),
  }),
  teacher: sourceInput,
  teacherTest: z.object({ input: sourceInput.optional() }),
  /** 沒給模型、強度的照這個來源現在的設定。 */
  defaultTeacher: z.object({ id: z.string(), ...choice }),
};

/** 已經在跑的首頁給的兩個一次性代碼：印出來的網址與自動打開的分頁各用一個。 */
export const enterCodes = z.object({ codes: z.tuple([z.string(), z.string()]) });
