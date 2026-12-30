// 網頁送進來的資料，進門先驗證。
import { z } from 'zod';
import { followUp, LESSON_MODES } from '../../shared/goals.ts';
import { DEFAULT_LANGUAGE, LANGUAGES, MESSAGE_MAX, nonEmpty } from '../../shared/rules.ts';
import { tutorHow, tutorInput, tutorName } from '../../shared/schemas/tutors.ts';
import { sourceInput } from '../teacher/index.ts';

/** 點到的那一塊：三個都要有內容，也不收別的欄位。 */
const filled = z.string().max(MESSAGE_MAX).refine(nonEmpty);
const target = z.strictObject({ board: filled, id: filled, excerpt: filled });

const clientId = z.string().max(100).optional();
const learnerEvent = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('answer'), turn: z.number().int(), optionIndex: z.number().int().min(0).optional(), dontKnow: z.boolean().optional(), clientId }),
  z.object({
    kind: z.literal('ask'), type: z.enum(['chat', 'quick', 'item', 'interactive']), text: z.string().trim().min(1).max(MESSAGE_MAX),
    target: target.optional(), values: z.looseObject({}).optional(), state: z.string().optional(), forTurn: z.number().int().optional(), clientId,
  }),
  z.object({ kind: z.enum(['end', 'retry', 'wait', 'reopen']) }),
]);

/** 知道老師讀不到從終端機收下的一些教材，還是要繼續。 */
const confirming = z.object({ confirmed: z.boolean().default(false) });
const importing = { ...confirming.shape, lessonId: z.string().optional(), text: z.string().max(MESSAGE_MAX).optional(), forTurn: z.number().int().optional() };

const language = z.enum(LANGUAGES);

/** 選哪個模型、想多深。 */
const choice = { model: z.string().trim().max(200).optional(), effort: z.string().trim().max(20).optional() };

export const inputs = {
  /** 只收內容或網址；帶了別的欄位（例如電腦上的路徑）就不收。 */
  material: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('file'), name: z.string().min(1).max(500), data: z.string(), ...importing }),
    z.strictObject({ kind: z.literal('url'), url: z.string().max(4000), ...importing }),
  ]),
  enter: z.object({ at: z.number(), proof: z.string() }),
  newLesson: z.object({ topic: z.string().max(20_000), mode: z.enum(LESSON_MODES), detail: z.string().optional(), tutor: z.string().nullable().default(null), materialIds: z.array(z.string()).max(50).default([]), language: language.default(DEFAULT_LANGUAGE) })
    .refine((o) => o.detail === undefined || followUp(o.mode, o.detail) !== null),
  event: learnerEvent.and(confirming),
  seen: z.object({ seen: z.number().int().min(0) }),
  lesson: z.union([
    z.strictObject({ title: z.string().max(1000) }),
    z.strictObject({ tutor: z.string() }),
    z.strictObject({ teacher: z.object({ sourceId: z.string(), ...choice }), confirmed: z.boolean().default(false) }),
  ]),
  deleted: z.object({ deletedAt: z.string() }),
  /** 只改有給的那一項；兩項都沒給就不收。 */
  preferences: z.object({ tutor: z.string().optional(), language: language.optional() }).refine((o) => o.tutor !== undefined || o.language !== undefined),
  /** formId：表單打開時產生，重送同一張表單才不會多一位。 */
  newTutor: tutorInput.extend({ formId: z.string().min(1).max(100) }),
  tutor: tutorInput,
  tryTutor: z.strictObject({ name: z.union([tutorName, z.string().trim().length(0)]).default(''), how: tutorHow, lessonId: z.string().optional(), language: language.default(DEFAULT_LANGUAGE) }),
  teacher: sourceInput,
  teacherTest: z.object({ input: sourceInput.optional() }),
  /** 沒給模型、強度的照這個來源現在的設定。 */
  defaultTeacher: z.object({ id: z.string(), ...choice }),
};
