// 學習者自己做的老師：存在資料根目錄的一個檔，不進課程資料夾；課程只記老師的編號。
import crypto from 'node:crypto';
import path from 'node:path';
import { z } from 'zod';
import { BrokenFile, openDataRoot, readSaved } from '../files/index.ts';
import type { Preferences, TutorInput, TutorView } from '../../shared/lesson.ts';
import { DEFAULT_TUTOR, isBuiltInTutor, isOwnTutorId, textLength, textWidth, TUTOR_COLORS, TUTOR_LIMITS, TUTORS, TUTORS_EN } from '../../shared/rules.mjs';
import { preferredLanguage, preferredTutor, savePreferences, writeFileAtomic } from './store.mjs';

const text = (max: number) => z.string().trim().refine((s) => textLength(s) >= 1 && textLength(s) <= max);
/** 名字，去掉頭尾空白後寬度 1 到 24：全形算 2、半形算 1。 */
export const tutorName = z.string().trim().refine((s) => textWidth(s) >= 1 && textWidth(s) <= TUTOR_LIMITS.name);
/** 怎麼講話，去掉頭尾空白後 1 到 300 字。 */
export const tutorHow = text(TUTOR_LIMITS.how);
/** 示範句；太長就截短，空白當成沒有。 */
export const tutorSample = z.string().transform((s) => Array.from(s.trim()).slice(0, TUTOR_LIMITS.sample).join(''));
const tutorFields = { name: tutorName, how: tutorHow, color: z.string().refine((c) => TUTOR_COLORS.some((x) => x.color === c)) };
export const tutorInput = z.strictObject({ ...tutorFields, sample: tutorSample.optional() });

const savedTutor = z.object({ id: z.string().refine(isOwnTutorId), formId: z.string(), ...tutorFields, sample: z.string() });
const savedFile = z.object({
  tutors: z.array(savedTutor),
  /** 刪掉的那幾位當時的表單編號：重送舊表單不會讓他們復活。 */
  deleted: z.array(z.string()),
});
type SavedTutor = z.infer<typeof savedTutor>;
type SavedFile = z.infer<typeof savedFile>;

export type TutorTrouble = 'name_taken' | 'tutor_limit' | 'tutor_deleted' | 'not_found' | 'tutors_broken' | 'not_saved' | 'invalid';
export class TutorProblem extends Error {
  status: 400 | 404 | 409 | 500;
  code: TutorTrouble;
  constructor(status: TutorProblem['status'], code: TutorTrouble, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const viewOf = ({ id, name, how, color, sample }: SavedTutor): TutorView => ({ id, name, style: '自訂', line: sample || how, how, color, mine: true });
const sameName = (a: string, b: string): boolean => a.normalize('NFKC').toLowerCase() === b.normalize('NFKC').toLowerCase();

export function openTutors(root: string) {
  const file = path.join(root, 'tutors.json');
  let reported = '';
  /** 清單；檔案壞掉時 null。每次都重讀，救回檔案之後不用重開。 */
  const read = (): SavedFile | null => {
    try {
      const saved = readSaved(file, (s) => savedFile.parse(JSON.parse(s))) ?? { tutors: [], deleted: [] };
      reported = '';
      return saved;
    } catch (e) {
      if (!(e instanceof BrokenFile)) throw e;
      if (reported !== e.message) process.stderr.write(`自訂老師讀不出來：${e.message}\n`);
      reported = e.message;
      return null;
    }
  };
  const mustRead = (): SavedFile => {
    const saved = read();
    if (!saved) throw new TutorProblem(500, 'tutors_broken', '自訂老師的清單檔讀不出來，現在不能新增、修改或刪除');
    return saved;
  };
  const write = (saved: SavedFile): void => {
    try {
      openDataRoot(root);
      writeFileAtomic(file, `${JSON.stringify(saved, null, 2)}\n`, { mode: 0o600 });
    } catch (e) {
      process.stderr.write(`自訂老師沒存成：${e instanceof Error ? e.message : e}\n`);
      throw new TutorProblem(500, 'not_saved', '沒存成，原本的老師都還在');
    }
  };
  const mustBeFree = (saved: SavedFile, name: string, self: string | null): void => {
    if ([...TUTORS, ...Object.values(TUTORS_EN), ...saved.tutors.filter((t) => t.id !== self)].some((t) => sameName(t.name, name))) throw new TutorProblem(409, 'name_taken', `已經有一位叫「${name}」了，換個名字`);
  };
  const own = (id: string): SavedTutor | null => read()?.tutors.find((t) => t.id === id) ?? null;
  /** 改「怎麼講話」又沒重新試講時，舊的示範句不算數了。 */
  const change = (saved: SavedFile, old: SavedTutor, input: TutorInput): TutorView => {
    mustBeFree(saved, input.name, old.id);
    const { sample = old.how === input.how ? old.sample : '', ...rest } = input;
    const next = { ...old, ...rest, sample };
    write({ ...saved, tutors: saved.tutors.map((t) => (t.id === old.id ? next : t)) });
    return viewOf(next);
  };

  return {
    preferences(): Preferences {
      const saved = read();
      const tutors = [...TUTORS, ...(saved?.tutors ?? []).map(viewOf)];
      const wanted = preferredTutor();
      return { tutor: tutors.some((t) => t.id === wanted) ? wanted : DEFAULT_TUTOR, language: preferredLanguage(), tutors, customBroken: saved === null };
    },
    /** 自訂老師現在的名字與講話方式；內建的、刪掉的、清單讀不出來時 null，由內建的講。 */
    voice(id: string): { name: string; how: string } | null {
      const t = own(id);
      return t && { name: t.name, how: t.how };
    },
    /** 確認選得到這位；清單讀不出來時，自訂的編號照收，檔案救回來就是原本那位。 */
    mustExist(id: string): void {
      if (isBuiltInTutor(id)) return;
      if (!isOwnTutorId(id)) throw new TutorProblem(400, 'invalid', '沒有這位老師');
      const saved = read();
      if (saved && !saved.tutors.some((t) => t.id === id)) throw new TutorProblem(400, 'tutor_deleted', '這位老師已經刪掉了');
    },
    /** 新課要用的老師編號；沒指定就用上次選的。清單讀不出來時照記原本選的那位。 */
    forNewLesson(id: string | null): string {
      if (id !== null) {
        this.mustExist(id);
        return id;
      }
      const wanted = preferredTutor();
      return isBuiltInTutor(wanted) || read() === null || own(wanted) ? wanted : DEFAULT_TUTOR;
    },
    /** 同一張表單（formId）再送一次是改同一位，不會多一位。fresh 是這次才新增的。 */
    create(formId: string, input: TutorInput): { tutor: TutorView; fresh: boolean } {
      const saved = mustRead();
      if (saved.deleted.includes(formId)) throw new TutorProblem(409, 'tutor_deleted', '這位老師已經刪掉了，再按一次就會新增一位');
      const sent = saved.tutors.find((t) => t.formId === formId);
      if (sent) return { tutor: change(saved, sent, input), fresh: false };
      if (saved.tutors.length >= TUTOR_LIMITS.count) throw new TutorProblem(409, 'tutor_limit', `自訂老師最多 ${TUTOR_LIMITS.count} 位，刪掉一位再新增`);
      mustBeFree(saved, input.name, null);
      const tutor: SavedTutor = { sample: '', ...input, id: `my-${crypto.randomUUID()}`, formId };
      write({ ...saved, tutors: [...saved.tutors, tutor] });
      return { tutor: viewOf(tutor), fresh: true };
    },
    update(id: string, input: TutorInput): TutorView {
      const saved = mustRead();
      const old = saved.tutors.find((t) => t.id === id);
      if (!old) throw new TutorProblem(404, 'not_found', '這位老師已經刪掉了');
      return change(saved, old, input);
    },
    /** 預設就是這位時改回內建的；用過的課不改紀錄，之後由內建的講。 */
    remove(id: string): void {
      const saved = mustRead();
      const old = saved.tutors.find((t) => t.id === id);
      if (!old) throw new TutorProblem(404, 'not_found', '這位老師已經刪掉了');
      write({ tutors: saved.tutors.filter((t) => t !== old), deleted: [...saved.deleted, old.formId] });
      if (preferredTutor() === id) savePreferences({ tutor: DEFAULT_TUTOR });
    },
  };
}
export type Tutors = ReturnType<typeof openTutors>;
