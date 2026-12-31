// 掛上播放器要的東西，上課的白板與重播共用。
import styles from './styles.module.css';

/** 放進播放器裡的一格，內容由 React 畫。 */
export function slot(): HTMLElement {
  const el = document.createElement('div');
  el.className = styles.slot;
  return el;
}
