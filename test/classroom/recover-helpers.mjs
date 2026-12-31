// 老師寫錯、卡住、當掉的測試共用。
import { commands, write } from '../helpers.mjs';

export const item = (page, id) => page.locator(`[data-id="${id}"]`);
/** 存下來的指令，只留看得出是哪一條的部分。 */
export const saved = (home, id) => commands(home.lessonDir(id)).map((c) => c.id ?? c.words ?? c.on ?? c.options);
export const bad = (id) => ({ ...write(id, '<p>放錯欄</p>', 'board'), place: 'nowhere' });

export const again = (page) => page.getByRole('button', { name: '再試一次' });
