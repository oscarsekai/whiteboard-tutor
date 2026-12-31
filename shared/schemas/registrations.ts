// 正在跑的程序登記自己的檔：終端機的白板 server、首頁、老師的程序。
import { z } from 'zod';

/** 一堂課的白板 server（server.json）。port 是 null 代表還在準備網頁。看不懂的編號當成 0，不會對到任何程序。 */
export const terminalRegistration = z.looseObject({
  pid: z.number().int().catch(0), port: z.number().nullable().catch(null), startedAt: z.string().optional().catch(undefined),
});
/** 白板 server 的登記，型別從上面的格式產生。 */
export type TerminalRegistration = z.infer<typeof terminalRegistration>;

/** 首頁（home-server.json）。start 是程序開始的時間；port 是 null 代表還在啟動。 */
export const homeRegistration = z.object({
  pid: z.number().int(), start: z.string(), port: z.number().int().nullable(), version: z.string(),
});
/** 首頁的登記，型別從上面的格式產生。 */
export type HomeRegistration = z.infer<typeof homeRegistration>;

/** 一次呼叫老師時開的程序。 */
export const runRegistration = z.object({ pid: z.number(), start: z.string() });
/** 老師程序的登記，型別從上面的格式產生。 */
export type RunRegistration = z.infer<typeof runRegistration>;
