import type { Language, LessonList, LessonView, Material, NewMaterial, Preferences, TeacherList } from '@shared/lesson.ts';
import { request } from '@/api/client.ts';
import type { NewLesson, NewLessonResult } from './types.ts';

// 這裡的請求失敗都丟 ApiError，由 hook 處理。

const at = (id: string) => `/api/lessons/${encodeURIComponent(id)}`;

/** 全部課程，新的在前面。錯誤：ApiError。副作用：無。 */
export const getLessons = () => request<LessonList>('GET', '/api/lessons');
/** 最近刪除的課，最近刪的在前面。錯誤：ApiError。副作用：無。 */
export const getDeletedLessons = () => request<LessonList>('GET', '/api/lessons?trash=1');
/** 改課名。錯誤：ApiError（空白是 empty_title，正在終端機上課是 terminal）。副作用：開著的課程頁跟著變。 */
export const updateTitle = (id: string, title: string) => request<LessonView>('PATCH', at(id), { title });
/** 移到最近刪除。錯誤：ApiError（不存在是 not_found，正在終端機上課是 terminal）。副作用：正在寫的先停掉。 */
export const removeLesson = (id: string) => request<void>('DELETE', at(id));
/** 從最近刪除移回。錯誤：ApiError（不在最近刪除是 not_found）。deletedAt 是清單上的刪除時間。副作用：課程回到清單；名稱被別堂課用掉時換一個 id。 */
export const restoreLesson = (id: string, deletedAt: string) => request<LessonView>('POST', `${at(id)}/restore`, { deletedAt });
/** 永久刪除最近刪除裡的課。錯誤：ApiError（不在最近刪除是 not_found）。deletedAt 是清單上的刪除時間。副作用：檔案刪掉，救不回來。 */
export const purgeLesson = (id: string, deletedAt: string) =>
  request<void>('DELETE', `/api/trash/${encodeURIComponent(id)}?deletedAt=${encodeURIComponent(deletedAt)}`);
/** 開一堂課。錯誤：ApiError（no_teacher 是沒有可以用的老師）。副作用：建立課程，老師開始備課。 */
export const createLesson = (lesson: NewLesson) => request<NewLessonResult>('POST', '/api/lessons', lesson);
/**
 * 附上一份教材，還沒開課。
 * 錯誤：ApiError（收不下的原因在 code，老師讀不到是 unreadable_by_teacher）。
 * 副作用：存在 server，沒開課的 24 小時後刪除；第一次附圖片會真的呼叫老師測看圖，最久要幾分鐘；檢查完之前中止 signal，server 就刪掉它。
 */
export const createMaterial = (material: NewMaterial, signal: AbortSignal) => request<Material>('POST', '/api/materials', material, signal);
/** 移除還沒開課的教材。錯誤：ApiError（已經不在是 not_found）。副作用：立刻刪除檔案。 */
export const removeMaterial = (id: string) => request<void>('DELETE', `/api/materials/${encodeURIComponent(id)}`);
/** 記住下一堂要用的老師，或介面的語言；沒給的那一項不變。錯誤：ApiError（自訂的已經刪掉是 tutor_deleted）。副作用：之後沿用。 */
export const updatePreferences = (change: { tutor: string } | { language: Language }) =>
  request<Preferences>('PUT', '/api/preferences', change);
/** 老師來源與預設的那一個。錯誤：ApiError。副作用：無。 */
export const getTeachers = () => request<TeacherList>('GET', '/api/teachers');
