const plain = (s: string): string => s.normalize('NFKC').trim().toLowerCase();

/** 課名符不符合搜尋字：不分大小寫與全形半形，空白的搜尋字都算符合。不丟錯。副作用：無。 */
export const titleMatches = (title: string, query: string): boolean => plain(title).includes(plain(query));
