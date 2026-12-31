// 換老師：左下角頭像，點了展開清單；換了下一回合生效。名字和示範句是學習者打的字，只用 textContent 放。
import type { Language, TutorView } from '../../shared/lesson.ts';
import { DEFAULT_TUTOR, tutorIn, TUTORS } from '../../shared/rules.ts';
import { tutorFaceSvg } from '../../shared/tutor-face.ts';
import { closeOnOutside, h } from '../dom.ts';
import type { LessonWords } from '../texts.ts';
import type { PlayerConfig } from '../types.ts';

function tutorFace({ id, color }: TutorView): HTMLElement {
  const face = h('span', { class: 'wb-tutor-face' });
  face.innerHTML = tutorFaceSvg(id, color);
  return face;
}

export interface TutorsOptions { language: Language; words: LessonWords; config: PlayerConfig; signal: AbortSignal }
export function createTutors({ language, words, config, signal }: TutorsOptions) {
  let tutors: TutorView[] = [];
  let current = DEFAULT_TUTOR;
  const list = h('div');
  const toggle = (): void => { el.classList.toggle('is-open'); };
  const button = h('button', { class: 'wb-tutor-btn', 'aria-label': words.tutor, title: words.tutor, onclick: toggle });
  const menu = h('div', { class: 'wb-tutor-menu' },
    h('div', { class: 'wb-tutor-head', text: words.tutor }), h('div', { class: 'wb-tutor-hint', text: words.tutorHint }), list);
  // 介面可以是另一種語言：這一塊標上課程的語言，樣式照它排英文
  const el = h('div', { class: 'wb-tutor', lang: language }, menu, button);
  closeOnOutside(el, signal);
  /** 選了就收起選單再做。 */
  const picked = (run: () => void) => () => {
    el.classList.remove('is-open');
    run();
  };
  function row(tutor: TutorView): HTMLElement {
    const t = tutorIn(tutor, language);
    const option = h('button', { class: 'wb-tutor-option', 'data-tutor': t.id, onclick: picked(() => config.onTutor?.(t.id)) },
      tutorFace(t), h('span', {}, h('b', { text: t.name }), h('i', { text: t.style }), h('small', { text: t.line })));
    const line = h('div', { class: 'wb-tutor-row' }, option);
    if (t.mine && config.onEditTutor) {
      const edit = picked(() => config.onEditTutor?.(t.id));
      line.append(h('button', { class: 'wb-tutor-edit', text: words.edit, 'aria-label': `${words.edit} ${t.name}`, onclick: edit }));
    }
    return line;
  }
  /** 換目前的老師頭像；清單裡沒有這位就顯示內建的第一位。 */
  function setTutor(id: string): void {
    const t = tutorIn(tutors.find((x) => x.id === id) ?? TUTORS.find((x) => x.id === DEFAULT_TUTOR) ?? TUTORS[0], language);
    current = t.id;
    button.dataset.tutor = t.id;
    button.replaceChildren(tutorFace(t), h('span', { class: 'wb-tutor-name', text: t.name }));
    for (const o of list.querySelectorAll<HTMLElement>('.wb-tutor-option')) o.classList.toggle('is-on', o.dataset.tutor === t.id);
  }
  /** 換老師清單；trouble 是自訂老師現在不能用的原因，寫在清單上面，也不能新增。 */
  function setTutors(given: TutorView[], trouble = ''): void {
    tutors = given;
    list.replaceChildren(...tutors.map(row));
    if (trouble) list.prepend(h('p', { class: 'wb-tutor-trouble', role: 'alert', text: trouble }));
    if (config.onEditTutor) {
      const add = h('button', { class: 'wb-tutor-new', text: words.addTutor, onclick: picked(() => config.onEditTutor?.(null)) });
      add.disabled = trouble !== '';
      list.append(add);
    }
    setTutor(current);
  }
  setTutors(config.tutors ?? TUTORS);
  return { el, setTutor, setTutors, tutor: (): string => current };
}
