// 學習者打字的地方：平常是一行的輸入框，老師請他自己寫的時候換成大的，只留一個地方打字。
import { MESSAGE_MAX } from '../../shared/rules.ts';
import { h } from '../dom.ts';
import type { LessonWords } from '../texts.ts';

export interface TypingOptions {
  words: LessonWords;
  /** 整個面板；請學習者寫的時候它有 is-writing。 */
  dock: HTMLElement;
  /** 「＋」，沒有匯入教材時是空的；跟著現在打字的框搬。 */
  attach: HTMLElement[];
  /** 附上的互動圖那一條，放在現在打字的框上面。 */
  chip: HTMLElement;
  /** 選項那一排，以及它平常排在誰前面。 */
  choices: HTMLElement; choicesBefore: HTMLElement;
  /** 有沒有附上互動圖：附上時問題可以留空。 */
  hasQuestion(): boolean;
  onSubmit(): void;
}
export function createTyping({ words, dock, attach, chip, choices, choicesBefore, hasQuestion, onSubmit }: TypingOptions) {
  const input = h('input', { type: 'text', placeholder: words.message, autocomplete: 'off' });
  const inputForm = h('form', { class: 'wb-input' }, ...attach, input);
  const label = h('label', { class: 'wb-write-label', for: 'wb-write' });
  const box = h('textarea', { id: 'wb-write', class: 'wb-write', rows: '2', maxlength: String(MESSAGE_MAX) });
  const sendBtn = h('button', { type: 'submit', class: 'wb-write-send', text: words.send });
  const bar = h('div', { class: 'wb-write-bar' }, sendBtn);
  const writeForm = h('form', { class: 'wb-write-form' }, label, box, bar);
  type Field = HTMLInputElement | HTMLTextAreaElement;
  let field: Field = input; // 現在在哪一個框打字
  let sentFrom: Field = input; // 上一次送出的字是從哪一個框拿的，沒送成時放回那裡
  /** 有字，或附上了互動圖才能送。 */
  const syncSend = (): void => { sendBtn.disabled = !box.value.trim() && !hasQuestion(); };
  const submit = (e: Event): void => {
    e.preventDefault();
    onSubmit();
  };
  inputForm.addEventListener('submit', submit);
  writeForm.addEventListener('submit', submit);
  box.addEventListener('input', syncSend);
  // 算式常常不只一行：Enter 換行，加 ctrl／cmd 才送出
  box.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.isComposing) submit(e);
  });
  return {
    inputForm, writeForm, syncSend,
    text: (): string => field.value,
    /** 現在是不是在大的輸入框打字。 */
    isWriting: (): boolean => field === box,
    focus: (): void => field.focus(),
    /** 拿走打好的字，框清空。 */
    take(): string {
      const text = field.value;
      sentFrom = field;
      field.value = '';
      syncSend();
      return text;
    },
    /** 把沒送成的字放回原本那個框；等的時候可能又打了新的字，接在後面。 */
    putBack(text: string): void {
      sentFrom.value = [text, sentFrom.value].filter((t) => t.trim()).join(sentFrom === box ? '\n' : ' ');
      syncSend();
    },
    /** ask 是要寫什麼的說明；null 是換回一行的輸入框。 */
    setAsk(ask: string | null): void {
      label.textContent = ask ?? '';
      if ((ask !== null) === (field === box)) return;
      const typing = document.activeElement === input;
      dock.classList.toggle('is-writing', ask !== null);
      if (ask === null) {
        field = input;
        inputForm.prepend(...attach);
        inputForm.before(chip);
        choicesBefore.before(choices);
        return;
      }
      field = box;
      // 選項出現之前就開始打的字一起帶過來，接在上次沒送出的草稿後面
      box.value = [box.value, input.value].filter((t) => t.trim()).join('\n');
      input.value = '';
      // 退路跟「交給老師」排同一排：面板矮一點，老師這一回合寫的才看得到
      bar.prepend(...attach, choices);
      writeForm.prepend(chip);
      syncSend();
      if (typing) box.focus();
    },
  };
}
