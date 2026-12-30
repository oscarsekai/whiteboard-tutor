// 掛上播放器要的東西，上課的白板與重播共用。
import katex from 'katex';
import 'katex/dist/katex.min.css';
import * as svg2roughjs from 'svg2roughjs';
import styles from './styles.module.css';

// 播放器從 window 找這兩個套件：白板頁與複習包是用 <script> 載入的
Object.assign(window, { katex, svg2roughjs });

/** 放進播放器裡的一格，內容由 React 畫。 */
export function slot(): HTMLElement {
  const el = document.createElement('div');
  el.className = styles.slot;
  return el;
}
