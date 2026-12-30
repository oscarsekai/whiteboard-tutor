import type { Preferences } from '@lib/shared/lesson.ts';
import { request } from '@/api/client.ts';

/** 全部老師與上次選的。錯誤：ApiError。副作用：無。 */
export const getPreferences = () => request<Preferences>('GET', '/api/preferences');
