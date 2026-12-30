// 老師的頭像：同一個圓臉，內建的換底色、頭髮與一件配件，自訂的只換底色。白板頁與首頁共用。沒有副作用、不丟錯。
import { TUTOR_COLORS } from './rules.ts';

const FACES: Record<string, [background: string, extra: string]> = {
  steady: ['#d7e8dc', [
    '<path d="M12 23c0-12 24-12 24 0l-3-3c-6 0-12-1-15-4-1 4-3 6-6 7z" fill="#4a4038"/>',
    '<g fill="none" stroke="#2a3140" stroke-width="1.6"><circle cx="19" cy="26" r="4"/>',
    '<circle cx="29" cy="26" r="4"/><path d="M23 26h2"/></g>',
  ].join('')],
  gossip: ['#ecd9b0', [
    '<path d="M12.5 21c0-13 23-13 23 0z" fill="#5d6b4a"/>',
    '<path d="M8 21.5h32" stroke="#4a563a" stroke-width="3" stroke-linecap="round"/>',
    '<path d="M13 18h22" stroke="#b4472a" stroke-width="2.4"/>',
    '<path d="M19 32.5c2-2 4-1 5 0 1-1 3-2 5 0" fill="none" stroke="#5b4030" stroke-width="2"',
    ' stroke-linecap="round"/><g transform="rotate(-10 36 41)">',
    '<rect x="29" y="35" width="13" height="11" rx="1.5" fill="#fff" stroke="#2a3140" stroke-width="1.2"/>',
    '<path d="M31.5 38.5h8M31.5 41h8M31.5 43.5h5" stroke="#2a3140" stroke-width="1"/></g>',
  ].join('')],
  detective: ['#dcd3c3', [
    '<path d="M14 18c1-13 19-13 20 0z" fill="#6b5236"/><path d="M13.5 15.5h21v3h-21z" fill="#2a3140"/>',
    '<path d="M6 20c6-3 30-3 36 0-6 2.5-30 2.5-36 0z" fill="#6b5236"/>',
    '<circle cx="35" cy="37" r="5.5" fill="#e9f3f8" stroke="#2a3140" stroke-width="2"/>',
    '<path d="M39 41l5 5" stroke="#2a3140" stroke-width="3" stroke-linecap="round"/>',
  ].join('')],
  chef: ['#f5d9c8', [
    '<path d="M14 20v-6c-6-1-5-9 1-8 2-6 16-6 18 0 6-1 7 7 1 8v6z" fill="#fff" stroke="#2a3140" stroke-width="1.2"/>',
    '<path d="M14 17.5h20" stroke="#2a3140" stroke-width="1"/><path d="M17 39l7 3 7-3-2 6-5-3-5 3z" fill="#b4472a"/>',
  ].join('')],
  fixer: ['#cfdde6', [
    '<path d="M12.5 21c0-13 23-13 23 0z" fill="#e0a92e"/><path d="M22 9h4v12h-4z" fill="#c48f1c"/>',
    '<path d="M9.5 21.5h29" stroke="#c48f1c" stroke-width="3" stroke-linecap="round"/>',
    '<path d="M34 46l6-8" stroke="#56616f" stroke-width="3.5" stroke-linecap="round"/>',
    '<path d="M38 33a5 5 0 1 0 6 5l-3.5 1-2-2z" fill="#56616f"/>',
  ].join('')],
};

/** 自訂老師的頭髮；底色是學習者選的。 */
const OWN_HAIR = '<path d="M12 24c-1-15 25-15 24 0-3-5-7-6-11-6-5 0-10 1-13 6z" fill="#5b4636"/>';

/** 一位老師的頭像 SVG 原始碼。color 是自訂老師選的顏色，不在清單裡的不放進標記；沒給就照編號畫內建的。 */
export function tutorFaceSvg(id: string, color?: string): string {
  const own = color !== undefined && TUTOR_COLORS.some((c) => c.color === color);
  const [bg, extra] = own ? [color, OWN_HAIR] : FACES[id] ?? FACES.steady;
  return [
    `<svg viewBox="0 0 48 48" aria-hidden="true">`,
    `<circle cx="24" cy="24" r="24" fill="${bg}"/><path d="M10 48c1-9 27-9 28 0z" fill="#fff"/>`,
    `<circle cx="24" cy="27" r="12" fill="#f3d9c2"/><circle cx="19.5" cy="26" r="1.5" fill="#2a3140"/>`,
    `<circle cx="28.5" cy="26" r="1.5" fill="#2a3140"/>`,
    `<path d="M20 33c2 3 6 3 8 0" fill="none" stroke="#2a3140" stroke-width="1.6" stroke-linecap="round"/>`,
    `${extra}</svg>`,
  ].join('');
}
