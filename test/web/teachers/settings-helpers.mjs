// 老師設定的測試共用的操作。
import { modelButton } from '../../model-menu.mjs';

/** 首頁按鈕上寫的模型。 */
export const shows = (page, name) => modelButton(page).filter({ hasText: name }).waitFor();
export const teachers = async (home) => (await home.api('GET', '/api/teachers')).json;
export const item = (dialog, name) => dialog.getByRole('listitem').filter({ hasText: name });
