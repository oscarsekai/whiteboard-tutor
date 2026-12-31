// 來源檢查：別的網站也能叫瀏覽器送請求到這台電腦，所以只認自己的網址。

export interface Asked { host: string | undefined; origin: string | undefined }

/**
 * 這個請求為什麼不能收；可以收時 null。hosts 是自己的網址，含 port。
 * wrong_host 是網域名稱被改指到本機，wrong_origin 是別的網頁送的。互動圖的隔離框什麼都不連，它的 Origin（null）不用放行。
 */
export function originProblem({ host, origin }: Asked, hosts: string[]): 'wrong_host' | 'wrong_origin' | null {
  if (host === undefined || !hosts.includes(host)) return 'wrong_host';
  return origin === undefined || origin === `http://${host}` ? null : 'wrong_origin';
}
export const WRONG_ORIGIN = '不接受其他網站送來的請求';
