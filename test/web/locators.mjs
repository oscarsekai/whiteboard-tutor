// 網頁的測試共用：找畫面上的東西。

/** 名字完全一樣的按鈕。 */
export const button = (scope, name) => scope.getByRole('button', { name, exact: true });
export const alert = (scope, text) => scope.getByRole('alert').filter({ hasText: text });
export const focused = (locator) => locator.evaluate((e) => e === document.activeElement);
/** 等它從畫面上消失。 */
export const gone = (locator) => locator.waitFor({ state: 'detached' });
