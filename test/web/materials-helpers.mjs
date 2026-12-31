// 附教材的畫面共用的操作，首頁與上課頁都用。
import { createCanvas } from '@napi-rs/canvas';
import { until } from '../fake-teacher.mjs';

export const file = (name, content = '內容') => ({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(content) });
export const picture = (name) => file(name, createCanvas(20, 20).toBuffer('image/png'));
/** 按附檔案，選這幾個。 */
export const choose = async (page, ...files) => {
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: '附檔案' }).click();
  await (await chooser).setFiles(files);
};
export const chip = (page, name) => page.getByRole('button', { name: `移除 ${name}` });
export const attached = async (page, name) => {
  await chip(page, name).waitFor();
  await until(async () => !/檢查|確認/.test(await chip(page, name).innerText()), `${name} 檢查完`);
};
export const start = (page) => page.getByRole('button', { name: '開始上課' });
export const alert = (page, text) => page.getByRole('alert').filter({ hasText: text });
export const useDefault = (home, id) => home.api('PUT', '/api/teachers/default', { id });
