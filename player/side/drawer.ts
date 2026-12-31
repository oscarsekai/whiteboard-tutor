// 側欄：白板目錄、這堂課的工具、查證標示。開或關只有這裡能改。
import type { WebCheck } from '../../shared/lesson.ts';
import { closeOnOutside, h } from '../dom.ts';
import type { FrameWords } from '../texts.ts';
import type { PlayerConfig } from '../types.ts';

// 側欄開或關記在瀏覽器裡
const KEY = 'whiteboard-tutor:side';
const ICON = '<svg viewBox="0 0 24 24" aria-hidden="true">'
  + '<rect x="3.5" y="4.5" width="17" height="15" rx="3"/><path d="M9.5 4.5v15"/></svg>';

export interface DrawerOptions {
  frame: FrameWords; config: PlayerConfig;
  /** 打開時掛 wb-side-open。 */
  root: HTMLElement;
  signal: AbortSignal;
  /** 是不是手機寬度：側欄蓋在白板上，開關不記住。 */
  isPhone(): boolean;
  /** 點了目錄裡的白板。 */
  onGoTo(board: string): void;
  /** 學習者開關了側欄。 */
  onToggle(): void;
}
export function createDrawer({ frame, config, root, signal, isPhone, onGoTo, onToggle }: DrawerOptions) {
  let opened = false;
  let warning = '';
  const tocList = h('ol', { class: 'wb-toc-list' });
  const check = h('div', { class: 'wb-check' });
  closeOnOutside(check, signal);
  // 沒有東西的組由樣式藏起標題
  const el = h('nav', { class: 'wb-side', 'aria-label': frame.side },
    ...(config.home ? [h('div', { class: 'wb-side-home' }, config.home)] : []),
    h('div', { class: 'wb-side-group wb-toc' }, h('b', { text: frame.boards }), tocList),
    h('div', { class: 'wb-side-group wb-side-lesson' },
      h('b', { text: frame.lesson }), h('div', { class: 'wb-side-tools' }, ...(config.tools ? [config.tools] : [])), check));
  // 按鈕不放在 stage 裡：手機寬度時側欄蓋在白板上，按鈕要留在側欄上面
  const button = h('button', { type: 'button', class: 'wb-side-btn', onclick: () => {
    set(!opened);
    remember();
    onToggle();
  } });
  button.innerHTML = ICON;
  function labelButton(): void {
    const label = opened ? frame.closeSide : frame.openSide;
    button.setAttribute('aria-label', warning ? frame.withWarning(label, warning) : label);
    button.setAttribute('aria-expanded', String(opened));
    button.title = warning;
    button.classList.toggle('has-warning', warning !== '');
  }
  function set(open: boolean): void {
    if (!open && el.contains(document.activeElement)) button.focus();
    opened = open;
    root.classList.toggle('wb-side-open', open);
    el.inert = !open;
    labelButton();
  }
  /** 學習者自己開關的才記住，手機寬度不記。 */
  function remember(): void {
    if (isPhone()) return;
    try {
      localStorage.setItem(KEY, opened ? '1' : '0');
    } catch {
      // 存不了就只在這次開啟有效
    }
  }
  /** 寬的時候照上次的選擇，沒有紀錄就打開。 */
  function openAtFirst(): boolean {
    try {
      return localStorage.getItem(KEY) !== '0';
    } catch {
      return true; // 瀏覽器不讓讀時照沒有紀錄
    }
  }
  /** 收起蓋在白板上的側欄（只有手機寬度會蓋著）；回傳有沒有收。 */
  function uncover(): boolean {
    if (!isPhone() || !opened) return false;
    set(false);
    return true;
  }
  signal.addEventListener('abort', () => root.classList.remove('wb-side-open'));

  const toc = new Map<string, HTMLElement>(); // 白板名稱 → 目錄裡的那一項
  /** 查證的警告收在側欄裡，所以側欄按鈕上也要看得出來。 */
  function warn(text: string): void {
    warning = text;
    labelButton();
  }
  return {
    el, button, check, uncover,
    /** 換到或離開手機寬度：換回那個寬度一開始的樣子，手機寬度一律收起。 */
    setPhone: (phone: boolean): void => set(!phone && openAtFirst()),
    /** 在目錄加一塊白板；已經有的不重複加。 */
    addBoard(board: string, title: string): void {
      if (toc.has(board)) return;
      const entry = h('li', {}, h('button', { text: title, onclick: () => {
        uncover(); // 側欄蓋在白板上，不收起會蓋住剛跳到的白板
        if (!config.onTocJump?.(board)) onGoTo(board);
      } }));
      toc.set(board, entry);
      tocList.append(entry);
    },
    /** 從目錄拿掉一塊白板。 */
    dropBoard(board: string): void {
      toc.get(board)?.remove();
      toc.delete(board);
    },
    /** 換查證標示：查過的列出來源，沒查過或只查過部分時說出來，側欄按鈕上也看得到。null 不顯示。 */
    setWebCheck(mark: WebCheck | null): void {
      check.replaceChildren();
      check.classList.remove('is-open', 'is-warning');
      if (!mark) return warn('');
      const text = { none: frame.notChecked, partial: frame.partlyChecked, verified: frame.sources(mark.sources.length) }[mark.status];
      const checked = mark.status === 'verified';
      check.classList.toggle('is-warning', !checked);
      warn(checked ? '' : text);
      if (!mark.sources.length) return check.append(h('span', { class: 'wb-btn', text }));
      const link = (url: string) => h('li', {}, h('a', { href: url, target: '_blank', rel: 'noopener noreferrer', text: url }));
      check.append(h('button', { class: 'wb-btn', text, onclick: () => check.classList.toggle('is-open') }),
        h('ul', { class: 'wb-check-list' }, ...mark.sources.map(link)));
    },
  };
}
