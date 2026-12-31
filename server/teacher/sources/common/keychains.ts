import path from 'node:path';
import type { Login } from '../source.ts';

export const mac = process.platform === 'darwin';

/** macOS：登入存在鑰匙圈的。 */
export const keychains = (home: string): Login => {
  const dir = path.join(home, 'Library', 'Keychains');
  return { readWrite: [dir], links: [{ at: 'Library/Keychains', to: dir }] };
};
