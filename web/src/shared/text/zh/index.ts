// 網頁的全部中文字，一頁一個檔。英文那份（en/）的形狀由這裡推出來：這裡加一條，那裡沒加就過不了 typecheck。
import { MATERIAL_GONE, MATERIAL_LIMIT, MATERIAL_PROBLEMS } from '@shared/materials.ts';
import { home } from './home.ts';
import { lesson } from './lesson.ts';
import { teachers } from './teachers.ts';
import { tutors } from './tutors.ts';

/** 網頁的全部中文字。錯誤：無。副作用：無。 */
export const zh = {
  app: '白板家教',
  pageTitle: (title: string) => `${title}｜白板家教`,
  language: '語言',
  languageNotSaved: '語言沒有記住，這次先照你選的顯示。',
  close: '關閉',
  retry: '再試一次',
  edit: '修改',
  back: '← 首頁',
  addTutor: '＋ 自訂老師',
  list: (items: string[]) => items.join('、'),
  bullet: (text: string) => `・${text}`,
  quote: (text: string) => `「${text}」`,

  days: {
    today: '今天', yesterday: '昨天', ago: (n: number) => `${n} 天前`,
    date: (at: Date, withYear: boolean) => `${withYear ? `${at.getFullYear()} 年 ` : ''}${at.getMonth() + 1} 月 ${at.getDate()} 日`,
  },

  materials: {
    ...MATERIAL_PROBLEMS,
    gone: MATERIAL_GONE,
    unreadable: { image: '這位老師看不懂圖', url: '這位老師打不開網頁，可以改附檔案或換老師' },
    unreadableShort: { image: '看不懂圖', url: '打不開網頁' },
    unreadableDefault: '讀不到',
    unreadableItem: (name: string, why: string) => `${name}（${why}）`,
    over: (name: string, count: number, unit: 'chars' | 'images') =>
      `加上「${name}」後合計 ${count} ${unit === 'chars' ? '字' : '張圖'}，一堂課的教材最多 ${MATERIAL_LIMIT.chars / 10_000} 萬字、${MATERIAL_LIMIT.images} 張圖`,
    remove: (name: string) => `移除 ${name}`,
    size: (count: number, unit: 'chars' | 'images') => `（${count} ${unit === 'chars' ? '字' : '張圖'}）`,
  },

  home,

  lesson,

  teachers,

  tutors,
};

/** 一種語言要有的全部文字。錯誤：無。副作用：無。 */
export type Text = typeof zh;
