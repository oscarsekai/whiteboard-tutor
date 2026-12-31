// 換 AI 與老師出錯的測試共用的操作。

export const settings = (page) => page.getByRole('dialog', { name: '老師用什麼跑？', exact: true });
export const resume = (page) => page.getByRole('button', { name: '繼續上課' }).click();
export const choice = (page) => page.locator('.wb-choice').first();
