// 匯入教材：輸入框旁的「＋」，上傳檔案或貼網址。格式、大小、網址先照共用規則擋過。
import type { Language } from '../../shared/lesson.ts';
import { MATERIAL_TYPES, materialFileProblem, materialUrlProblem } from '../../shared/rules.ts';
import { closeOnOutside, h } from '../dom.ts';
import type { LessonWords } from '../texts.ts';

export interface MaterialOptions {
  words: LessonWords;
  /** 擋下來的原因用哪種語言說。 */
  hintLanguage: Language;
  signal: AbortSignal;
  onFile(file: File): void;
  onUrl(url: string): void;
  /** 不能交給老師的原因。 */
  onProblem(text: string): void;
}
export function createMaterial({ words, hintLanguage, signal, onFile, onUrl, onProblem }: MaterialOptions) {
  const accept = Object.keys(MATERIAL_TYPES).map((x) => `.${x}`).join(',');
  const fileInput = h('input', { type: 'file', class: 'wb-file', accept });
  const urlInput = h('input', { type: 'text', placeholder: words.urlHint, autocomplete: 'off' });
  const closeUrl = (): void => urlForm.classList.remove('is-open');
  const urlForm = h('form', { class: 'wb-url' }, urlInput,
    h('button', { type: 'submit', class: 'wb-url-send', text: words.send }),
    h('button', { type: 'button', class: 'wb-url-cancel', text: words.cancel, onclick: closeUrl }));
  const closeMenu = (): void => button.classList.remove('is-open');
  const choose = (text: string, run: () => void) => h('button', { type: 'button', text, onclick: () => {
    closeMenu();
    run();
  } });
  const button = h('div', { class: 'wb-attach' },
    h('div', { class: 'wb-attach-menu' },
      choose(words.upload, () => fileInput.click()),
      choose(words.pasteUrl, () => {
        urlForm.classList.add('is-open');
        urlInput.focus();
      })),
    h('button', { type: 'button', class: 'wb-attach-btn', text: '＋', onclick: () => button.classList.toggle('is-open') }));
  closeOnOutside(button, signal);
  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (!file) return;
    const problem = materialFileProblem(file.name, file.size, hintLanguage);
    if (problem) onProblem(problem);
    else onFile(file);
  });
  urlForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const url = urlInput.value.trim();
    const problem = materialUrlProblem(url, hintLanguage);
    if (problem) return onProblem(problem);
    urlInput.value = '';
    closeUrl();
    onUrl(url);
  });
  return { button, urlForm, fileInput, closeMenu };
}
