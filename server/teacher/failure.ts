// 從各家的錯誤文字認出原因。認不出來時是 crashed，畫面顯示程式最後的訊息。
import { TeacherFailure, type FailureCode } from './types.ts';

const PATTERNS: [FailureCode, RegExp[]][] = [
  ['quota', [
    /usage limit|rate.?limit|quota|insufficient_quota|credit balance|out of credits|exceeded your current|resource.?exhausted/i,
    /too many requests|\b429\b|limit reached|hit your .*limit/i,
  ]],
  ['login', [
    /not logged in|please run \/login|log ?in again|sign in|unauthori[sz]ed|authentication|invalid.{0,12}api.?key|incorrect api key/i,
    /api key not valid|oauth|refresh.?token|token (has )?expired|\b401\b|missing bearer/i,
  ]],
  ['model', [
    /model.{0,60}(not found|not exist|not supported|unsupported|unavailable|not available|do(es)? not have access|invalid)/i,
    /(unknown|invalid|unsupported) model|no such model|issue with the selected model/i,
  ]],
  ['too_long', [/context.{0,20}(length|window)|prompt is too long|too many tokens|maximum context/i]],
  ['network', [
    /ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|network error|connection error|fetch failed|could not resolve/i,
    /error sending request/i,
  ]],
];

const DETAIL_MAX = 600;

/** 錯誤文字的最後一段，去掉終端機色碼與 key。 */
export function cleanDetail(text: string, secrets: string[] = []): string {
  let out = text.replace(/\u001b\[[0-9;]*[A-Za-z]/g, '').trim();
  // 長的先換：短的是長的一部分時，先換短的會留下一截
  for (const s of secrets.toSorted((a, b) => b.length - a.length)) if (s.length >= 4) out = out.split(s).join('***');
  return out.length > DETAIL_MAX ? `…${out.slice(-DETAIL_MAX)}` : out;
}

export function failureFrom(text: string, secrets: string[] = []): TeacherFailure {
  const found = PATTERNS.find(([, list]) => list.some((re) => re.test(text)));
  return new TeacherFailure(found?.[0] ?? 'crashed', cleanDetail(text, secrets));
}
