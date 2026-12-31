// 播放器的全部樣式。順序就是誰蓋過誰：每一種圖自己的樣式跟著它的畫法進來，夾在中間。
// 網頁要最先引用這個檔，別的檔先引用到圖的話順序就變了。
import './player.css';
import './figures/index.ts';
import './after-figures.css';
