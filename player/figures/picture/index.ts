// AI 插圖：還在畫、畫好了、沒畫成的樣子，狀態變了就換上去。生圖在 server。
import { pictureKey } from '../../../shared/rules.ts';
import { h } from '../../dom.ts';
import type { Item } from '../../ink/item.ts';
import { anim, FADE_IN } from '../../ink/pen.ts';
import type { MakeFigure } from '../figure.ts';
import { addCaption, fadeIn } from '../tools.ts';
import './picture.css';

export const picture: MakeFigure = ({ live, words, speed, pictures = {} }) => {
  const states = new Map(Object.entries(pictures));
  function render(it: Item, { fade = false } = {}): void {
    const { cmd } = it;
    const state = states.get(pictureKey(cmd));
    it.el.replaceChildren();
    const box = h('div', { class: 'wb-illus' });
    if (state?.status === 'ready' && state.src) {
      const img = h('img', { src: state.src, alt: typeof cmd.caption === 'string' ? cmd.caption : '' });
      box.append(img);
      box.classList.add('is-ready');
      if (fade) anim(img, FADE_IN, 400, 0, 'ease-out');
    } else if (state?.status === 'failed' || state?.status === 'ready' || (!live && !state)) {
      // 複習包不會再收到狀態更新：沒生成的照失敗顯示
      box.classList.add('is-failed');
      box.append(h('div', { class: 'wb-illus-failed', text: words.pictureFailed }));
    } else {
      box.classList.add('is-pending');
      box.append(h('div', { class: 'wb-drawing-badge', text: words.drawing }));
    }
    it.el.append(box);
    addCaption(it, cmd.caption);
  }
  return {
    draw(it) {
      render(it);
      return { el: it.el, animate: () => [fadeIn(it, speed())] };
    },
    setPicture(key, state, items) {
      const prev = states.get(key);
      states.set(key, state);
      if (prev?.status === state.status && prev.src === state.src) return;
      for (const it of items) if (pictureKey(it.cmd) === key) render(it, { fade: state.status === 'ready' });
    },
  };
};
