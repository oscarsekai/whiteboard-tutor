// 側欄與白板周圍的按鈕：縮放、「⋯」（自動／手動、速度、教案）、暫停、結束、舉手、換老師。
import type { Language } from '../../shared/lesson.ts';
import { QUICK_REPLIES } from '../../shared/rules.ts';
import { closeOnOutside, h } from '../dom.ts';
import type { FrameWords, LessonWords } from '../texts.ts';
import type { PlayerConfig } from '../types.ts';
import { createBlueprint } from './blueprint.ts';
import { createDrawer, type DrawerOptions } from './drawer.ts';
import { createSettings } from './settings.ts';
import { createTutors } from './tutors.ts';

export interface SideOptions extends Pick<DrawerOptions, 'root' | 'signal' | 'isPhone' | 'onGoTo'> {
  config: PlayerConfig;
  /** 課程的語言。 */
  language: Language;
  words: LessonWords; frame: FrameWords;
  live: boolean;
  /** 開好的空控制列，按鈕放進去。 */
  topLeft: HTMLElement; topRight: HTMLElement;
  onZoom(factor: number): void;
  /** 開關了側欄。 */
  onSide(): void;
  onShowAll(): void;
  onTogglePause(): void;
  /** 打開了舉手選單，menu 是要排位置的那一塊。 */
  onRaise(menu: HTMLElement): void;
  /** 要在狀態列提示一下。 */
  onFlash(text: string, ms: number): void;
}

/** 建立側欄與按鈕。 */
export function createSide(options: SideOptions) {
  const { config, language, words, frame, live, root, topLeft, topRight, signal, isPhone, onGoTo } = options;
  const drawer = createDrawer({ frame, config, root, signal, isPhone, onGoTo, onToggle: options.onSide });
  const settings = createSettings(words);
  const tutors = createTutors({ language, words, config, signal });

  // ---- 左上：縮放。手機寬度時收進「⋯」 ----
  const zoomPct = h('span', { class: 'wb-zoom-pct', text: '100%' });
  const zoomPill = h('div', { class: 'wb-pill wb-zoom' },
    h('button', { 'aria-label': words.zoomOut, text: '−', onclick: () => options.onZoom(1 / 1.2) }), zoomPct,
    h('button', { 'aria-label': words.zoomIn, text: '+', onclick: () => options.onZoom(1.2) }));
  topLeft.append(...(config.lead ? [config.lead] : []), zoomPill);

  // ---- 右上：視窗窄於 900px 時收進「⋯」選單；寬的時候選單攤開、「⋯」藏起來（樣式決定） ----
  const moreBtn = h('button', { class: 'wb-btn wb-more-btn', text: '⋯', onclick: () => more.classList.toggle('is-open') });
  const blueprint = createBlueprint({
    words, frame, signal, load: () => config.loadBlueprint(), onFlash: options.onFlash, fallback: () => moreBtn,
  });
  const moreMenu = h('div', { class: 'wb-more-menu' }, ...settings.els, blueprint.button);
  const more = h('div', { class: 'wb-more' }, moreMenu, moreBtn);
  closeOnOutside(more, signal);
  topRight.append(more, live
    ? h('button', { class: 'wb-btn wb-end', text: words.end, onclick: () => config.onEnd?.() })
    : h('button', { class: 'wb-btn wb-showall', text: words.showAll, onclick: options.onShowAll }));
  const pauseBtn = h('button', { class: 'wb-btn wb-pause', text: words.pause, onclick: options.onTogglePause });

  // ---- 右下：三個快速回應收進「舉手」，點了才展開，選了就送出並收起 ----
  const quickRow = h('div', { class: 'wb-quick' }, ...QUICK_REPLIES[language].map((text) => h('button', { text, onclick: () => {
    raise.classList.remove('is-open');
    config.onQuick?.(text);
  } })));
  // 介面可以是另一種語言：這一塊標上課程的語言，樣式照它排英文
  const raiseBtn = h('button', { class: 'wb-btn wb-raise-btn', text: words.raise, onclick: () => {
    if (raise.classList.toggle('is-open')) options.onRaise(quickRow);
  } });
  const raise = h('div', { class: 'wb-raise', lang: language }, quickRow, raiseBtn);

  const menus = { check: drawer.check, raise, more, tutor: tutors.el };
  type Menu = keyof typeof menus;
  drawer.setWebCheck(config.webCheck ?? null);
  // 複習包一開始就列出全部白板
  for (const { board, title } of config.boardList ?? []) drawer.addBoard(board, title);

  // ---- 對外的功能 ----
  return {
    el: drawer.el, sideBtn: drawer.button, pauseBtn, raise, tutorBox: tutors.el, panel: blueprint.panel,
    addBoard: drawer.addBoard, dropBoard: drawer.dropBoard, uncover: drawer.uncover, setWebCheck: drawer.setWebCheck,
    setTutor: tutors.setTutor, setTutors: tutors.setTutors, tutor: tutors.tutor,
    /** 學習者現在選的速度與手動。 */
    pace: settings.pace,
    /** 改縮放按鈕中間的百分比。 */
    setZoom(percent: number): void { zoomPct.textContent = `${percent}%`; },
    /** 換到或離開手機寬度：縮放按鈕搬進或搬出「⋯」，側欄換回那個寬度一開始的樣子。 */
    setPhone(phone: boolean): void {
      if (phone) moreMenu.prepend(zoomPill);
      else topLeft.append(zoomPill);
      drawer.setPhone(phone);
    },
    /** 收起打開的選單；沒給就全部。 */
    closeMenus(names: Menu[] = ['check', 'raise', 'more', 'tutor']): void {
      for (const name of names) menus[name].classList.remove('is-open');
    },
    setPaused(paused: boolean): void { pauseBtn.textContent = paused ? words.resume : words.pause; },
  };
}
