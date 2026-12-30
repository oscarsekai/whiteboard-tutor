import type { ModelList, SourceView, TeacherChoice, TeacherList } from '@lib/shared/lesson.ts';
import { request } from '@/api/client.ts';
import type { SourceInput } from './types.ts';

// 這裡的請求失敗都丟 ApiError，由 hook 處理。

const at = (id: string) => `/api/teachers/${encodeURIComponent(id)}`;

/** 老師來源與預設的那一個。錯誤：ApiError。副作用：無。 */
export const getTeachers = () => request<TeacherList>('GET', '/api/teachers');
/** 一家現在有哪些模型；問不到時 models 是 null。錯誤：ApiError。副作用：server 可能執行那家的程式問清單，不送提示詞。 */
export const getModels = (id: string) => request<ModelList>('GET', `${at(id)}/models`);
/** 新增一個來源。錯誤：ApiError（folder_not_allowed 時 items 是哪個資料夾、為什麼）。副作用：存進設定檔。 */
export const createTeacher = (input: SourceInput) => request<SourceView>('POST', '/api/teachers', input);
/** 修改一個來源。錯誤：同上，換了網址沒填 key 是 key_required。副作用：存進設定檔，設定變了之前的測試結果就不算。 */
export const updateTeacher = (id: string, input: SourceInput) => request<SourceView>('PUT', at(id), input);
/** 刪掉一個來源，回傳刪掉之後的清單。錯誤：ApiError。副作用：刪的是預設時，改用第一個偵測到的。 */
export const removeTeacher = (id: string) => request<TeacherList>('DELETE', at(id));
/** 測一個來源，最久要幾分鐘；結果在回傳的 check。沒給 input 是測已存的；有給就測改過之後的，通過才存。錯誤：ApiError（不能用時 teacher_unavailable）。副作用：真的呼叫老師，記住結果。 */
export const createTeacherTest = (id: string, input?: SourceInput) => request<SourceView>('POST', `${at(id)}/test`, { input });
/** 設成新課要用的，有給模型、強度就一起換。錯誤：ApiError（測過沒通過是 check_failed），這時兩樣都沒變。副作用：之後新開的課都用它。 */
export const updateDefaultTeacher = ({ sourceId: id, model, effort }: TeacherChoice) => request<TeacherList>('PUT', '/api/teachers/default', { id, model, effort });
