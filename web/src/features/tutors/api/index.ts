import type { Language, TutorInput, TutorView } from '@shared/lesson.ts';
import { request } from '@/api/client.ts';

// 這裡的請求失敗都丟 ApiError，由 hook 處理。

const at = (id: string) => `/api/tutors/${encodeURIComponent(id)}`;

/** 新增一位自訂老師；同一個 formId 再送是同一位。錯誤：ApiError（name_taken、tutor_limit、tutor_deleted、tutors_broken、not_saved）。副作用：寫進自訂老師清單。 */
export const createTutor = (input: TutorInput & { formId: string }) => request<TutorView>('POST', '/api/tutors', input);
/** 修改一位自訂老師。錯誤：同上，已經刪掉是 not_found。副作用：寫進自訂老師清單。 */
export const updateTutor = (id: string, input: TutorInput) => request<TutorView>('PUT', at(id), input);
/** 刪掉一位自訂老師。錯誤：ApiError（not_found、tutors_broken、not_saved）。副作用：預設是他時改回文老師。 */
export const removeTutor = (id: string) => request<void>('DELETE', at(id));
/**
 * 用這個講法試講一句；給了 lessonId 就用那堂課的語言。
 * 錯誤：ApiError（no_teacher、check_failed、timeout、failed、replaced、not_found）；中止時是 network。
 * 副作用：真的叫一次 AI；中止 signal，server 就停掉。
 */
export const createTrial = (input: { name?: string; how: string; lessonId?: string; language: Language }, signal: AbortSignal) =>
  request<{ text: string }>('POST', '/api/tutors/try', input, signal);
