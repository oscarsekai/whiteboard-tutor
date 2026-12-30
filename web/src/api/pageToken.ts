import { PAGE_TOKEN_KEY } from '@lib/shared/page-token.ts';

/**
 * 現在的網頁權杖，由進門那一頁（/enter）存進來；沒有就是空字串，server 會回 no_entry。每次請求都重讀：重開首頁之後，新打開的分頁會換成新的。
 * 錯誤：瀏覽器不給讀時當成沒有。副作用：讀 localStorage。
 */
export function pageToken(): string {
  try {
    return localStorage.getItem(PAGE_TOKEN_KEY) ?? '';
  } catch (e) {
    if (!(e instanceof DOMException)) throw e;
    return '';
  }
}
