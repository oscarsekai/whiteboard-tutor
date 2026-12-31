// 一排選項：字母圓圈、複習包裡他選了哪個、寫了什麼。
import type { BoardCommand } from '../../shared/lesson.ts';
import { h } from '../dom.ts';

const LETTERS = ['A', 'B', 'C'];

/**
 * 選項開頭若是跟字母圓圈同一個字母加分隔符號（`A.`、`A、`、`(A)`、`（A）`…），顯示時拿掉，圓圈已經標了。
 * 只改顯示，送出的事件仍是完整的選項字串。
 */
function dropLetter(text: string, letter: string): string {
  if (!letter) return text;
  const m = new RegExp(`^\\s*(?:[(（]${letter}[)）]|${letter}[.．、:：)）])\\s*`, 'i').exec(text);
  return m && m[0].length < text.length ? text.slice(m[0].length) : text;
}

export const optionsOf = (cmd: BoardCommand): string[] => (Array.isArray(cmd.options) ? cmd.options.map(String) : []);

/** onPick 沒給就只能看；chosen 是他選過的那個。 */
interface Picking { chosen: number | null; onPick?(index: number): void }
/** 每個選項一顆按鈕。 */
export function choiceButtons(cmd: BoardCommand, { chosen, onPick }: Picking): HTMLElement[] {
  return optionsOf(cmd).map((option, i) => {
    const letter = LETTERS.at(i) ?? '';
    const button = h('button', { type: 'button', class: 'wb-choice' },
      h('span', { class: 'wb-choice-letter', text: letter }), h('span', { class: 'wb-choice-text', text: dropLetter(option, letter) }));
    if (chosen === i) button.classList.add('is-chosen');
    if (onPick) button.addEventListener('click', () => onPick(i));
    return button;
  });
}
/** 複習包：老師請他寫什麼、他寫了什麼。 */
export const writtenAnswer = (task: string, wrote: string | null): HTMLElement =>
  h('div', { class: 'wb-wrote' }, h('b', { text: task }), ...(wrote === null ? [] : [h('p', { text: wrote })]));
