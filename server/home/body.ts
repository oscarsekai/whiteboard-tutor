import type { Context } from 'hono';
import type { z } from 'zod';
import { checked, Refusal } from './refusal.ts';

/** 讀 JSON 本文並檢查格式；不對就丟 400。 */
export async function bodyOf<T>(c: Context, schema: z.ZodType<T>): Promise<T> {
  let data: unknown;
  try {
    data = await c.req.json();
  } catch {
    throw new Refusal(400, 'invalid', '不是合法的 JSON');
  }
  return checked(schema, data);
}
