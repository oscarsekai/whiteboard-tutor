// 網址：從老師寫的文字與上網紀錄裡找出來，並比對是不是同一頁。只有純函式：沒有副作用、不丟錯。

/** 遇到這些字就是網址結束了：空白、引號、全形標點、破折號與刪節號。 */
const URL_TEXT = /https?:\/\/[^\s"'<>\\\]}`|，。、；：！？（）「」『』【】《》〈〉—―─…～]+/gi;

/** 沒有配對的右括號之後都不算：網址常寫在括號裡，自己也可能帶一對括號。 */
function trimmed(url: string): string {
  let open = 0;
  let end = url.length;
  for (let i = 0; i < url.length; i++) {
    if (url[i] === '(') open += 1;
    else if (url[i] === ')' && --open < 0) {
      end = i;
      break;
    }
  }
  return url.slice(0, end).replace(/[.,;:!?*]+$/, '');
}

/** 內容裡的每個網址，不重複；不是文字時先轉成 JSON。 */
export const urlsIn = (v: unknown): string[] =>
  [...new Set(((typeof v === 'string' ? v : JSON.stringify(v)) ?? '').match(URL_TEXT)?.map(trimmed) ?? [])];

/** 把一段文字切成網址與其他部分，接起來就是原文。逗號、括號後面緊接著本機路徑時，網址到那裡為止。 */
export function splitByUrl(text: string): { url: boolean; text: string }[] {
  const parts: { url: boolean; text: string }[] = [];
  let at = 0;
  for (const m of text.matchAll(URL_TEXT)) {
    const url = trimmed(m[0].split(/(?<=\()(?=(?:file:|~|[A-Za-z]:)?[\\/])|[,;|](?=(?:file:|~|[A-Za-z]:)?[\\/])/i)[0]);
    parts.push({ url: false, text: text.slice(at, m.index) }, { url: true, text: url });
    at = m.index + url.length;
  }
  parts.push({ url: false, text: text.slice(at) });
  return parts;
}

/** 同一頁會得到同一個字串：不看協定、www、網域大小寫、結尾斜線、錨點、中文有沒有編碼，也不看搜尋服務加的 utm 參數。`#/` 開頭的錨點是單頁網站的另一頁，要看。 */
export function pageKey(url: string): string {
  let page = url;
  try {
    const u = new URL(url);
    // 一段一段拿掉，其他參數的寫法才不會跟著變
    const query = u.search.slice(1).split('&').filter((part) => part && !part.startsWith('utm_')).join('&');
    page = `${u.host.replace(/^www\./, '')}${u.pathname.replace(/\/+$/, '')}${query && `?${query}`}${/^#!?\//.test(u.hash) ? u.hash : ''}`;
    page = decodeURI(page.replace(/%[0-9a-f]{2}/gi, (code) => code.toUpperCase()));
  } catch {
    // 老師寫的不一定是完整的網址，或編碼有缺：照原樣比
  }
  return page;
}
