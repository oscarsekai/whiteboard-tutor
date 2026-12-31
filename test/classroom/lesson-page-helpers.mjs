// 上課頁的按鈕與動作：幾個測試檔共用。


export const item = (page, id) => page.locator(`[data-id="${id}"]`);
export const post = (home, id, event) => home.api('POST', `/api/lessons/${id}/events`, event);
/** 打開一堂已經寫好的課，播到可以作答。 */
export const resume = async (home, id) => {
  const page = await home.page(`/lessons/${id}`);
  await page.getByRole('button', { name: '繼續上課' }).click();
  await page.locator('.wb-choice').first().waitFor();
  return page;
};
/** 在輸入框發問，等 server 回應了才返回。 */
export const say = async (page, text) => {
  await page.locator('.wb-input input').fill(text);
  const answered = page.waitForResponse((r) => r.url().endsWith('/events'));
  await page.locator('.wb-input input').press('Enter');
  await answered;
};

export const end = (page) => page.getByRole('button', { name: '結束課程' });

export const download = (page) => page.getByRole('link', { name: '下載複習包' });

export const again = (page) => page.getByRole('button', { name: '再試一次' });
