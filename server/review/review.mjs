// `export`：單檔複習包。
import fs from 'node:fs';
import path from 'node:path';
import { FILES, LessonError, readLessonHead, readCommands, readEvents, writeFileAtomic } from '../library/store.mjs';
import { readWebCheck } from '../library/home-record.ts';
import { learnerBlueprint } from '../library/blueprint.ts';
import { isReopened } from '../../shared/board/history.ts';
import { readAssets } from '../classroom/illustrate.mjs';
import { withoutLocalPaths } from './local-paths.ts';
import { newNonce } from '../page/limits.ts';
import { buildPage } from '../page/page.ts';
import { isWrittenAnswer, lessonLanguage } from '../../shared/rules.ts';
import { withoutPlaceholders } from '../../shared/board/interactive.ts';

/** 每回合被選的選項：forTurn 是該回合的最後一筆 choice 事件的 optionIndex。 */
export function chosenOptions(events) {
  const chosen = {};
  for (const e of events) {
    if (e.name === 'learner_said' && e.type === 'choice') chosen[e.forTurn] = e.optionIndex;
  }
  return chosen;
}

/** 老師請學習者寫的那幾回合，他寫了什麼。 */
export const writtenAnswers = (events) => Object.fromEntries(events.filter(isWrittenAnswer).map((e) => [e.forTurn, e.text]));

/** 已生好的插圖用 data URI 內嵌（複習包仍是單一檔案、不連 server）；沒生成的照失敗顯示。 */
function embeddedAssets(dir) {
  const out = {};
  for (const [key, a] of Object.entries(readAssets(dir))) {
    let src = null;
    if (a.status === 'ready' && typeof a.file === 'string' && !a.file.includes('/')) {
      try {
        src = `data:${a.mimeType || 'image/png'};base64,${fs.readFileSync(path.join(dir, FILES.assetsDir, a.file)).toString('base64')}`;
      } catch {
        src = null;
      }
    }
    out[key] = src ? { status: 'ready', src } : { status: 'failed' };
  }
  return out;
}

/** 終端機那邊重做複習包；網頁接手或再繼續上的課留著上一次的，丟錯說明原因。要在終端機的鎖裡呼叫。 */
export function terminalReview(dir) {
  if (isReopened(readEvents(dir))) throw new LessonError('這堂課從網頁再繼續上了，還沒下課：複習包留著上一次的，下課後再匯出', { status: 409 });
  return exportReview(dir);
}

/** 產生或覆寫 review.html，回傳絕對路徑。 */
export function exportReview(dir) {
  const events = readEvents(dir);
  const saved = readLessonHead(dir);
  const language = lessonLanguage(saved);
  const plan = learnerBlueprint(dir);
  const data = {
    head: { title: saved.title, language }, // 其他欄位有本機路徑，複習包用不到
    blueprint: plan && withoutLocalPaths(plan, language),
    commands: withoutPlaceholders(readCommands(dir)),
    chosen: chosenOptions(events),
    wrote: writtenAnswers(events),
    assets: embeddedAssets(dir),
    webCheck: readWebCheck(dir),
  };
  const file = path.join(dir, FILES.review);
  writeFileAtomic(file, buildPage({ mode: 'review', data, nonce: newNonce() }));
  return file;
}
