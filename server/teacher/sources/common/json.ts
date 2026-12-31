// 讀 agent 印出來的 JSON：每一家的格式都不保證，拿到什麼都不丟錯。
export type Json = Record<string, unknown>;

export const isJson = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
export const obj = (v: unknown): Json => (isJson(v) ? v : {});
export const str = (v: unknown): string => (typeof v === 'string' ? v : '');
export const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
export const rows = (v: unknown): Json[] => list(v).filter(isJson);
export const texts = (v: unknown): string[] => list(v).filter((x) => typeof x === 'string');

/** 不是 JSON 物件的（例如提醒）是 null。 */
export function parseJson(text: string): Json | null {
  try {
    const v: unknown = JSON.parse(text);
    return isJson(v) ? v : null;
  } catch {
    return null;
  }
}
