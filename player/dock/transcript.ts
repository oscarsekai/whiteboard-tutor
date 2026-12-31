// 講稿：整句顯示、卡拉 OK，以及請學習者寫的時候拿掉重複的句子。
import type { Language } from '../../shared/lesson.ts';
import { h } from '../dom.ts';

/** 一句話開頭可有可無的字（標點與空白都拿掉之後），和句子在哪裡結束；英文的句點後面要有空白，小數和網址才不會被切開。 */
const SENTENCES: Record<Language, { opening: RegExp; end: RegExp }> = {
  'zh-Hant': { opening: /^(?:請你|換你|現在|請|先)+/u, end: /(?<=[。！？!?])/u },
  en: { opening: /^(?:nowyourturn|yourturn|now|please|first)+/u, end: /(?<=[.!?]\s)/u },
};
/**
 * 講稿裡跟「要寫什麼」重複的整句拿掉，同一件事在面板上只說一次。
 * 只差標點和句首的「請」「先」這類字才算重複：拿錯會少掉老師真的說過的話，例如「先不要寫出你算到哪裡」。
 */
function withoutRepeats(text: string, ask: string, language: Language): string {
  const { opening, end } = SENTENCES[language];
  const plain = (t: string): string => t.replace(/[\s\p{P}]/gu, '').toLowerCase().replace(opening, '');
  return text.split(end).filter((sentence) => plain(sentence) !== plain(ask)).join('').trim();
}

export function createTranscript(language: Language, signal: AbortSignal) {
  const el = h('div', { class: 'wb-transcript' });
  let full = ''; // 整句講稿；請學習者寫的時候只顯示一部分
  let asked: string | null = null; // 正在請學習者寫什麼
  function render(): void {
    const text = asked === null ? full : withoutRepeats(full, asked, language);
    if (el.textContent !== text) el.textContent = text;
  }
  // 講稿放不下、要捲才看得完時，鍵盤也要走得到它；放得下就不多一站
  const observer = new ResizeObserver(() => {
    if (el.scrollHeight > el.clientHeight) el.tabIndex = 0;
    else el.removeAttribute('tabindex');
  });
  observer.observe(el);
  signal.addEventListener('abort', () => observer.disconnect());
  return {
    el,
    /** 請學習者寫什麼；講稿已經唸完，只留沒跟它重複的部分。null 是沒有在請。 */
    setAsked(ask: string | null): void {
      asked = ask;
      render();
    },
    /** 整句一次顯示（已唸完的樣式）。 */
    set(text: string): void {
      full = text;
      render();
    },
    /** 換講稿並開始卡拉 OK：整句先出現；回傳 mark(p)，唸到 p（0 到 1）為止的字變成深色粗體。 */
    karaoke(text: string): (p: number) => void {
      full = text;
      const letters = Array.from(text, (c) => ({ span: h('span', { class: 'wb-kc', text: c }), weight: /\S/.test(c) ? 1 : 0 }));
      el.replaceChildren(...letters.map(({ span }) => span));
      const total = letters.reduce((sum, { weight }) => sum + weight, 0) || 1;
      let read = 0;
      let acc = 0;
      return (p) => {
        while (read < letters.length && (acc + letters[read].weight) / total <= p + 1e-9) {
          acc += letters[read].weight;
          letters[read++].span.classList.add('is-read');
        }
      };
    },
  };
}
