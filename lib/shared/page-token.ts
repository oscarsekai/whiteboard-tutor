/** 網頁把它的權杖放在這個標頭送給 server；server 核對的是同一個。 */
export const PAGE_TOKEN_HEADER = 'x-whiteboard-page';
/** 進門那一頁把權杖存在 localStorage 的這個名字底下，網頁從這裡讀。 */
export const PAGE_TOKEN_KEY = 'whiteboard-tutor:page-token';
