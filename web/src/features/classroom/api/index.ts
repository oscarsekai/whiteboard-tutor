import type { LearnerEvent, LessonView, Material, NewMaterial, TeacherChoice, Update } from '@shared/lesson.ts';
import { openStream, request, type StreamHandlers } from '@/api/client.ts';
import type { LessonDetail } from './types.ts';

// 這裡的請求失敗都丟 ApiError，由 hook 處理。

const at = (id: string) => `/api/lessons/${encodeURIComponent(id)}`;

/** 一堂課現在的狀態與教案。錯誤：ApiError（不存在是 not_found）。副作用：無。 */
export const getLesson = (id: string) => request<LessonDetail>('GET', at(id));
/** 送出學習者做的事。confirmed：知道老師讀不到從終端機收下的一些教材，還是要繼續。錯誤：ApiError（已經答過是 answered；讀不到一些教材、還沒確認是 confirm，items 是哪些）。副作用：寫進課堂紀錄，可能讓老師開始寫。 */
export const createEvent = (id: string, event: LearnerEvent, confirmed: boolean) =>
  request<{ seq: number }>('POST', `${at(id)}/events`, { ...event, confirmed });
/** 上課中匯入一份教材。錯誤：ApiError（收不下的原因在 code，老師讀不到是 unreadable_by_teacher；讀不到之前的教材、還沒確認是 confirm）。副作用：寫進課堂紀錄，老師開始寫；老師還沒測過看圖時會先測，最久要幾分鐘。 */
export const createMaterial = (id: string, material: NewMaterial, confirmed: boolean) =>
  request<Material>('POST', '/api/materials', { ...material, lessonId: id, confirmed });
/** 移除這堂課的一份教材。錯誤：ApiError（老師正在用是 bad_status，已經不在是 not_found）。副作用：刪除檔案，之後的回合老師收不到。 */
export const removeMaterial = (id: string, materialId: string) =>
  request<void>('DELETE', `/api/materials/${encodeURIComponent(materialId)}?lesson=${encodeURIComponent(id)}`);
/** 記下看到第幾條。錯誤：ApiError。副作用：只會往後，不會往回。 */
export const updateSeen = (id: string, seen: number) => request<void>('PUT', `${at(id)}/seen`, { seen });
/** 換這堂課的口吻，下一回合生效。錯誤：ApiError。副作用：也記成下一堂課的預設。 */
export const updateTutor = (id: string, tutor: string) => request<LessonView>('PATCH', at(id), { tutor });
/** 換這堂課的老師來源與模型，下一次請老師寫時生效。錯誤：ApiError（讀不到一些教材、還沒確認是 confirm，items 是哪些）。副作用：圖片還沒測過時會真的呼叫老師測，最久要幾分鐘。 */
export const updateTeacher = (id: string, teacher: TeacherChoice, confirmed: boolean) =>
  request<LessonView>('PATCH', at(id), { teacher, confirmed });
/** 把這堂課移到最近刪除。錯誤：ApiError（不存在是 not_found）。副作用：正在寫的先停掉。 */
export const removeLesson = (id: string) => request<void>('DELETE', at(id));
/** 停掉終端機那邊的白板 server，之後這堂課從網頁上。錯誤：ApiError（已經不在終端機上課是 not_terminal，停不掉是 still_running）。副作用：終端機不能再寫這堂課；它收尾時會等還在畫的插圖，最久一分半鐘。 */
export const createTakeover = (id: string) => request<LessonView>('POST', `${at(id)}/takeover`, {});
/** 插圖的網址。錯誤：無。副作用：無。 */
export const assetUrl = (id: string, file: string) => `${at(id)}/assets/${encodeURIComponent(file)}`;
/** 下載複習包的網址；從沒上完過的課會被拒絕。錯誤：無。副作用：無。 */
export const reviewUrl = (id: string) => `${at(id)}/review`;
/** 接這堂課的推送，先補送已經有的。錯誤：不丟錯，看 onConnection。副作用：開著一條連線直到關閉。 */
export const openLessonStream = (id: string, handlers: StreamHandlers<Update>) => openStream<Update>(`${at(id)}/stream`, handlers);
