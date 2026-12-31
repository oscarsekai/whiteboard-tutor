// 自訂老師：表單送來的內容，與存檔（tutors.json）。
import { z } from 'zod';
import { isOwnTutorId, textLength, textWidth, TUTOR_COLORS, TUTOR_LIMITS } from '../rules.ts';

const text = (max: number) => z.string().trim().refine((s) => textLength(s) >= 1 && textLength(s) <= max);
/** 名字，去掉頭尾空白後寬度 1 到 24：全形算 2、半形算 1。 */
export const tutorName = z.string().trim().refine((s) => textWidth(s) >= 1 && textWidth(s) <= TUTOR_LIMITS.name);
/** 怎麼講話，去掉頭尾空白後 1 到 300 字。 */
export const tutorHow = text(TUTOR_LIMITS.how);
/** 示範句；太長就截短，空白當成沒有。 */
const tutorSample = z.string().transform((s) => Array.from(s.trim()).slice(0, TUTOR_LIMITS.sample).join(''));
const tutorFields = { name: tutorName, how: tutorHow, color: z.string().refine((c) => TUTOR_COLORS.some((x) => x.color === c)) };

/** 自訂老師表單的內容。 */
export const tutorInput = z.strictObject({ ...tutorFields, sample: tutorSample.optional() });
/** 表單的內容，型別從上面的格式產生。 */
export type TutorInput = z.infer<typeof tutorInput>;

const savedTutor = z.object({ id: z.string().refine(isOwnTutorId), formId: z.string(), ...tutorFields, sample: z.string() });
/** 存下來的一位自訂老師，型別從上面的格式產生。 */
export type SavedTutor = z.infer<typeof savedTutor>;

/** 整個檔。 */
export const savedTutors = z.object({
  tutors: z.array(savedTutor),
  /** 刪掉的那幾位當時的表單編號：重送舊表單不會讓他們復活。 */
  deleted: z.array(z.string()),
});
/** 全部自訂老師，型別從上面的格式產生。 */
export type SavedTutors = z.infer<typeof savedTutors>;
