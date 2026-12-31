// 英文版畫面的測試共用的操作。
import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';

const shots = process.env.WHITEBOARD_TUTOR_SHOTS; // 給人看的截圖放哪；沒給就不拍
export const shot = async (page, name) => { if (shots) await page.screenshot({ path: path.join(shots, `${name}.png`) }); };

/** 畫面上看得到的字，加上 aria-label、placeholder、title、alt；語言切換的「中文」與 skip 裡學習者寫的內容不算。 */
const chineseOn = (page, skip = []) => page.evaluate((allowed) => {
  const han = /\p{Script=Han}/u;
  const found = [];
  const clean = (text) => allowed.reduce((t, a) => t.replaceAll(a, ''), text);
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n; (n = walker.nextNode());) {
    const el = n.parentElement;
    if (el.closest('script, style, [lang="zh-Hant"]') || !el.checkVisibility({ visibilityProperty: true })) continue;
    if (han.test(clean(n.data))) found.push(n.data.trim());
  }
  for (const el of document.querySelectorAll('[aria-label], [title], [placeholder], [alt]')) {
    for (const a of ['aria-label', 'title', 'placeholder', 'alt'])
      if (han.test(clean(el.getAttribute(a) ?? ''))) found.push(`${a}=${el.getAttribute(a)}`);
  }
  if (han.test(clean(document.title))) found.push(`標題=${document.title}`);
  return found;
}, skip);
export const noChinese = async (page, where, skip) => assert.deepEqual(await chineseOn(page, skip), [], `${where} 沒有漢字`);
export const button = (page, name) => page.getByRole('button', { name, exact: true });
export const english = (home) => home.api('PUT', '/api/preferences', { language: 'en' });
