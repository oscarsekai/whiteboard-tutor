// 老師設定的測試共用的操作。
import { modelButton } from '../../model-menu.mjs';

export const teachers = async (home) => (await home.api('GET', '/api/teachers')).json;
export const item = (dialog, name) => dialog.getByRole('listitem').filter({ hasText: name });
