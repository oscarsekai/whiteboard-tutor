// 進門鑰匙：長期鑰匙只留在這台電腦的檔案裡，網址帶一次性代碼，瀏覽器拿到的是簽過名的隨機值，外加一把網頁權杖。
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { isErrno, openDataRoot } from '../files/index.ts';

/** 跟在跑的 server 要代碼的證明多久內有效。 */
const PROOF_MS = 60_000;

const sameText = (a: string, b: string): boolean => {
  const [x, y] = [Buffer.from(a), Buffer.from(b)];
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

/** 讀這個資料根目錄的鑰匙，沒有就產生一把；只有本人可讀寫。 */
export function openKey(root: string) {
  const file = path.join(root, 'home.key');
  openDataRoot(root);
  try {
    fs.writeFileSync(file, crypto.randomBytes(32).toString('hex'), { mode: 0o600, flag: 'wx' });
  } catch (e) {
    if (!isErrno(e, 'EEXIST')) throw e; // 已經有了就沿用
  }
  const key = fs.readFileSync(file, 'utf8').trim();
  if (key.length < 32) throw new Error(`鑰匙檔壞了，請刪除後重新啟動：${file}`);
  const sign = (text: string): string => crypto.createHmac('sha256', key).update(text).digest('hex');
  const cookieId = (value: string | undefined): string | null => {
    const [id, signature] = (value ?? '').split('.');
    return id && signature && sameText(signature, sign(`cookie:${id}`)) ? id : null;
  };
  const started = crypto.randomBytes(24).toString('hex');
  const tokenFor = (id: string): string => sign(`page:${started}:${id}`);
  /**
   * 這個 cookie 的網頁權杖；cookie 無效時 null。cookie 不分 port，這台電腦上別的 port 的程式收得到；
   * 權杖存在網頁的 localStorage，分 port，別人拿不到，從 cookie 也推不出來。由 cookie 簽出來，不用另外存。
   * 首頁關著的時候，占用同一個 port 的程式讀得到它，所以每次啟動換一批，舊的失效。
   */
  const pageToken = (cookie: string | undefined): string | null => {
    const id = cookieId(cookie);
    return id && tokenFor(id);
  };
  const codes = new Set<string>();

  return {
    /** cookie 不分 port：名稱帶上這個資料根目錄的代號，兩個首頁同時開著也不會互相蓋掉。 */
    cookieName: `wb_home_${sign('cookie-name').slice(0, 8)}`,
    /** 新的 cookie 與它的網頁權杖。 */
    newCookie(): { cookie: string; pageToken: string } {
      const id = crypto.randomBytes(24).toString('hex');
      return { cookie: `${id}.${sign(`cookie:${id}`)}`, pageToken: tokenFor(id) };
    },
    cookieOk: (value: string | undefined): boolean => cookieId(value) !== null,
    pageToken,
    pageTokenOk(cookie: string | undefined, given: string | undefined): boolean {
      const token = pageToken(cookie);
      return token !== null && sameText(given ?? '', token);
    },
    newCode(): string {
      const code = crypto.randomBytes(24).toString('hex');
      codes.add(code);
      return code;
    },
    /** 用掉一個代碼；用過或沒發過時 false。 */
    useCode: (code: string): boolean => codes.delete(code),
    /** 證明自己讀得到鑰匙，但不把鑰匙送出去：那個 port 上也可能是別的程式。 */
    proof: (port: number, at = Date.now()): { at: number; proof: string } => ({ at, proof: sign(`enter:${port}:${at}`) }),
    proofOk: (port: number, given: { at: number; proof: string }): boolean =>
      Math.abs(Date.now() - given.at) < PROOF_MS && sameText(given.proof, sign(`enter:${port}:${given.at}`)),
  };
}
export type HomeKey = ReturnType<typeof openKey>;
