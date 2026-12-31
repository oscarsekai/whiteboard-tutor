// 模型選單與老師設定的操作，首頁與上課頁共用。

const MODEL_LABEL = /^換(這堂課的)? AI 模型$/;
/** 寫著現在用哪個模型的按鈕；它貼著的選單。 */
export const modelButton = (page) => page.getByTitle(MODEL_LABEL);
export const modelMenu = (page) => page.getByRole('dialog', { name: MODEL_LABEL });
/** 選單左邊的一家、右邊的一個模型。 */
export const sourceTab = (page, name) => modelMenu(page).getByRole('group', { name: '哪一家' }).getByRole('button', { name });
export const modelRow = (page, name) => modelMenu(page).getByRole('group', { name: '模型', exact: true }).getByRole('button', { name });
export const levelSlider = (page) => modelMenu(page).getByRole('slider', { name: '思考強度' });
/** 打開選單（已經開著就不按），選這一家的這個模型。 */
export async function pickModel(page, source, model) {
  if (!await modelMenu(page).count()) await modelButton(page).click();
  await sourceTab(page, source).click();
  await modelRow(page, model).click();
}
/** 從選單的設定鈕打開老師設定。 */
export async function openSettings(page) {
  await modelButton(page).click();
  await modelMenu(page).getByRole('button', { name: /^老師設定/ }).click();
  const dialog = page.getByRole('dialog', { name: '老師用什麼跑？', exact: true });
  await dialog.waitFor();
  return dialog;
}
/** 等到按鈕上寫的是這個模型。 */
export const shows = (page, name) => modelButton(page).filter({ hasText: name }).waitFor();
