// 選老師與自訂老師的畫面共用的操作。

export const GRANNY = { name: '阿嬤', how: '講話慢慢來，常常說「你看喔」。', color: '#f3c9c0' };
export const button = (scope, name) => scope.getByRole('button', { name, exact: true });
export const alert = (scope, text) => scope.getByRole('alert').filter({ hasText: text });
export const chosen = (page) => page.getByRole('button', { name: /^換老師：/ });
export const list = (page) => page.getByRole('dialog', { name: '選老師' });
export const form = (page) => page.getByRole('dialog', { name: /^(自訂老師|修改.*)$/ });
export const nameBox = (page) => form(page).getByRole('textbox', { name: /^名字/ });
export const howBox = (page) => form(page).getByRole('textbox', { name: /^怎麼講話/ });
export const save = (page) => form(page).getByRole('button', { name: /^存起來/ });
export const gone = (locator) => locator.waitFor({ state: 'detached' });
export const add = async (home, more = {}) =>
  (await home.api('POST', '/api/tutors', { formId: `api-${more.name ?? ''}`, ...GRANNY, ...more })).json;
export const prefs = async (home) => (await home.api('GET', '/api/preferences')).json;

/** 從首頁打開新增的表單。 */
export async function openNew(page) {
  await chosen(page).click();
  await button(list(page), '＋ 自訂老師').click();
  await form(page).waitFor();
}
export const fill = async (page, { name, how }) => {
  await nameBox(page).fill(name);
  await howBox(page).fill(how);
};
