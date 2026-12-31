// 單檔複習包：放哪些內容、存成檔案。
import fs from 'node:fs';
import { isReopened } from '../../shared/board/history.ts';
import { withoutPlaceholders } from '../../shared/board/interactive.ts';
import { isWrittenAnswer, lessonLanguage } from '../../shared/rules.ts';
import type { LessonEvent } from '../../shared/schemas/records.ts';
import { learnerBlueprint } from '../library/blueprint.ts';
import { LessonError } from '../library/errors.ts';
import { readWebCheck } from '../library/home-record.ts';
import { pictureFile, pictureOf, readPictures } from '../library/pictures.ts';
import { saveReview } from '../library/review-file.ts';
import { readCommands, readEvents, readLessonHead } from '../library/store.ts';
import { newNonce } from '../page/limits.ts';
import type { Pages } from '../page/page.ts';
import { withoutLocalPaths } from './local-paths.ts';

/** 每回合被選的選項：forTurn 是該回合的最後一筆 choice 事件的 optionIndex。 */
export const chosenOptions = (events: LessonEvent[]): Record<number, number> => Object.fromEntries(events
  .flatMap((e) => (e.name === 'learner_said' && e.type === 'choice' ? [[e.forTurn, e.optionIndex]] : [])));

/** 老師請學習者寫的那幾回合，他寫了什麼。 */
export const writtenAnswers = (events: LessonEvent[]): Record<number, string> =>
  Object.fromEntries(events.filter(isWrittenAnswer).map((e) => [e.forTurn, e.text]));

function embedded(dir: string, file: string, mimeType: string | undefined): { status: 'ready'; src: string } | { status: 'failed' } {
  try {
    const data = fs.readFileSync(pictureFile(dir, file)).toString('base64');
    return { status: 'ready', src: `data:${mimeType || 'image/png'};base64,${data}` };
  } catch {
    return { status: 'failed' };
  }
}
/** 已生好的插圖用 data URI 內嵌（複習包仍是單一檔案、不連 server）；沒生成的照失敗顯示。 */
const embeddedAssets = (dir: string) => Object.fromEntries(Object.entries(readPictures(dir)).map(([key, entry]) => {
  const { status, file, mimeType } = pictureOf(entry) ?? {};
  return [key, status === 'ready' && file && !file.includes('/') ? embedded(dir, file, mimeType) : { status: 'failed' }];
}));

/** 複習包裡放什麼。課程讀不出來時丟錯。 */
function reviewData(dir: string) {
  const events = readEvents(dir);
  const saved = readLessonHead(dir);
  const language = lessonLanguage(saved);
  const plan = learnerBlueprint(dir);
  return {
    head: { title: saved.title, language }, // 其他欄位有本機路徑，複習包用不到
    blueprint: plan && withoutLocalPaths(plan, language),
    commands: withoutPlaceholders(readCommands(dir)),
    chosen: chosenOptions(events),
    wrote: writtenAnswers(events),
    assets: embeddedAssets(dir),
    webCheck: readWebCheck(dir),
  };
}

/** 從網頁再繼續上、還沒下課的，複習包留著上一次的：丟錯說明。 */
function mustBeOver(dir: string): void {
  if (isReopened(readEvents(dir))) {
    throw new LessonError('這堂課從網頁再繼續上了，還沒下課：複習包留著上一次的，下課後再匯出', { status: 409 });
  }
}

/** 終端機那邊能不能重做這堂課的複習包：再繼續上的、讀不出來的都不行，丟錯說明原因。要在終端機寫入裡呼叫。 */
export function checkTerminalReview(dir: string): void {
  mustBeOver(dir);
  reviewData(dir);
}

/** 做複習包；pages 是這一版打包好的網頁。 */
export function openReviews(pages: Pick<Pages, 'review'>) {
  /** 產生或覆寫複習包，回傳絕對路徑。 */
  const save = (dir: string): string => saveReview(dir, pages.review(reviewData(dir), newNonce()));
  return {
    save,
    /** 同上，給終端機用；再繼續上的不做。 */
    saveFromTerminal(dir: string): string {
      mustBeOver(dir);
      return save(dir);
    },
  };
}
export type Reviews = ReturnType<typeof openReviews>;
