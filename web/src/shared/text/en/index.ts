// 網頁的全部英文字，形狀跟 zh/ 一樣。同一個東西全站用同一個字，對照在 GLOSSARY.md。
import { MATERIAL_LIMIT } from '@shared/materials.ts';
import { MATERIAL_MAX_MB } from '@shared/rules.ts';
import { count } from './common.ts';
import { home } from './home.ts';
import { lesson } from './lesson.ts';
import { teachers } from './teachers.ts';
import { tutors } from './tutors.ts';
import type { Text } from '../zh/index.ts';

/** 網頁的全部英文字。錯誤：無。副作用：無。 */
export const en: Text = {
  app: 'Whiteboard Tutor',
  pageTitle: (title) => `${title} | Whiteboard Tutor`,
  language: 'Language',
  languageNotSaved: 'Your language choice wasn’t saved, but it is used for now.',
  close: 'Close',
  retry: 'Try again',
  edit: 'Edit',
  back: '← Home',
  addTutor: '+ Create a teacher',
  list: (items) => items.join(', '),
  bullet: (text) => `• ${text}`,
  quote: (text) => `“${text}”`,

  days: {
    today: 'Today', yesterday: 'Yesterday', ago: (n) => `${count(n, 'day')} ago`,
    date: (at, withYear) => at.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(withYear ? { year: 'numeric' } : {}) }),
  },

  materials: {
    unsupported: 'Only PDFs, images (png, jpg, webp, gif) and plain text (txt, md) work',
    too_big: `The file is too big. The limit is ${MATERIAL_MAX_MB} MB per file`,
    broken: 'The file is damaged or can’t be read',
    empty_file: 'The file is empty',
    encrypted: 'The file has a password. Remove it first',
    over_limit:
      `Over the limit. A lesson can have up to ${MATERIAL_LIMIT.chars.toLocaleString('en-US')} ` +
      `characters and ${MATERIAL_LIMIT.images} pictures`,
    too_long: 'This is more than this teacher can take. Use something shorter, or change the AI',
    bad_url: 'That link isn’t right. It has to start with http:// or https://',
    gone: 'It was kept too long and has been deleted. Please attach it again',
    unreadable: {
      image: 'This teacher can’t read pictures',
      url: 'This teacher can’t open web pages. Attach a file instead, or change the AI',
    },
    unreadableShort: { image: 'can’t read pictures', url: 'can’t open web pages' },
    unreadableDefault: 'can’t read it',
    unreadableItem: (name, why) => `${name} (${why})`,
    over: (name, n, unit) =>
      `With “${name}” that makes ${count(n, unit === 'chars' ? 'character' : 'picture')}. A lesson can have up to ` +
      `${MATERIAL_LIMIT.chars.toLocaleString('en-US')} characters and ${MATERIAL_LIMIT.images} pictures`,
    remove: (name) => `Remove ${name}`,
    size: (n, unit) => ` (${count(n, unit === 'chars' ? 'character' : 'picture')})`,
  },

  home,

  lesson,

  teachers,

  tutors,
};
