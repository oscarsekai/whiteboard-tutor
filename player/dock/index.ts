// 作答面板：把講稿、選項、打字的框、教材、附上互動圖、狀態列接起來，並決定學習者送出什麼。
// 正在等哪一題、附上哪張圖，只有這裡能改。
import type { BoardCommand, Language } from '../../shared/lesson.ts';
import { asksToWrite, DONT_KNOW, endsClass, WRITE_DEFAULT } from '../../shared/rules.ts';
import { h } from '../dom.ts';
import type { Question } from '../ink/item.ts';
import type { FrameWords, LessonWords } from '../texts.ts';
import type { PlayerConfig } from '../types.ts';
import { choiceButtons, optionsOf, writtenAnswer } from './choices.ts';
import { createMaterial } from './material.ts';
import { createStatus, type StatusOptions } from './status.ts';
import { createTranscript } from './transcript.ts';
import { createTyping } from './typing.ts';

export interface DockOptions {
  /** 開好的空面板，內容放進去。 */
  el: HTMLElement;
  config: PlayerConfig;
  /** 課程的語言；提示用哪種語言。 */
  language: Language; hintLanguage: Language;
  words: LessonWords; frame: FrameWords;
  live: boolean;
  /** 中止時停掉計時與監聽。 */
  signal: AbortSignal;
  /** 下課了沒。 */
  isEnded(): boolean;
  /** 選項出現了。 */
  onChoices(cmd: BoardCommand): void;
}
interface ChoiceOptions {
  /** 複習包裡他選了哪個、寫了什麼。 */
  chosen?: number | null; wrote?: string | null;
  /** 能不能作答。 */
  interactive?: boolean;
}

/** 建立作答面板。 */
export function createDock({ el, config, language, hintLanguage, words, frame, live, signal, isEnded, onChoices }: DockOptions) {
  let choicesFor: BoardCommand | null = null; // 正在等學習者回答的那條 ask
  let asking: Question | null = null; // 附上的互動圖
  const transcript = createTranscript(language, signal);
  const status = createStatus({ dock: el, words, frame, signal });
  const choicesRow = h('div', { class: 'wb-choices' });
  const dontKnow = h('button', { class: 'wb-dontknow', text: DONT_KNOW[language], onclick: () => config.onQuick?.(DONT_KNOW[language]) });

  // ---- 打字與送出 ----
  /** 從請學習者寫的框送出的字，要說明回答的是哪一回合。要在拿走字之前算。 */
  const answering = (): { forTurn?: number } =>
    (typing.isWriting() && typing.text().trim() && choicesFor ? { forTurn: choicesFor.turn } : {});
  // 框裡打的那句話跟著教材一起送出
  const material = createMaterial({
    words, hintLanguage, signal,
    onFile(file) {
      const answer = answering();
      config.onMaterialFile?.(file, typing.take(), answer);
    },
    onUrl(url) {
      const answer = answering();
      config.onMaterialUrl?.(url, typing.take(), answer);
    },
    onProblem: (text) => flashStatus(text, 4000),
  });
  const materialNote = h('div', { class: 'wb-material-note' });
  const askState = h('span');
  const askChip = h('div', { class: 'wb-ask-chip' }, askState,
    h('button', { type: 'button', 'aria-label': words.detach, text: '✕', onclick: () => setAsking(null) }));
  const typing = createTyping({
    words, dock: el, chip: askChip, choices: choicesRow, choicesBefore: dontKnow,
    attach: config.onMaterialFile || config.onMaterialUrl ? [material.button] : [],
    hasQuestion: () => asking !== null,
    onSubmit() {
      if (asking) return sendAsk(asking);
      if (!typing.text().trim()) return;
      const answer = answering();
      config.onChat?.(typing.take(), answer);
    },
  });
  function setAsking(question: Question | null): void {
    asking = question;
    askState.textContent = question ? words.attached(question.current().state) : '';
    askChip.classList.toggle('is-shown', question !== null);
    typing.syncSend();
  }
  /** 送出互動圖的「問老師」，帶上它當下的數值。 */
  function sendAsk(question: Question): void {
    const answer = answering();
    const typed = typing.take();
    setAsking(null);
    config.onAsk?.({ text: typed.trim() ? typed : words.askState, target: question.target(), ...question.current(), ...answer }, {
      inputText: typed,
      // 那張圖已經不是互動圖、被改寫，或已經下課時不放回
      reattach: () => { if (!isEnded() && question.alive()) setAsking(question); },
    });
  }
  /** ask 是請學習者寫什麼；null 是換回一行的輸入框。 */
  function setWriting(ask: string | null): void {
    if (!live) return;
    transcript.setAsked(ask);
    typing.setAsk(ask);
  }

  // ---- 收起面板 ----
  // 收起來看白板時剩一顆按鈕打開。老師開口、出題、在等老師、有話要說時自己打開，才不會漏看
  const foldBtn = h('button', { type: 'button', class: 'wb-fold', text: frame.fold, onclick: () => {
    fold(true);
    openBtn.focus();
  } });
  const openBtn = h('button', { type: 'button', class: 'wb-unfold', onclick: () => {
    fold(false);
    foldBtn.focus();
  } });
  function fold(folded: boolean): void {
    openBtn.textContent = choicesFor ? frame.backToQuestion : frame.unfold;
    el.classList.toggle('is-folded', folded);
  }
  function flashStatus(text: string, ms: number): void {
    fold(false);
    status.flash(text, ms);
  }

  config.dockSlot?.classList.add('wb-dock-slot');
  if (config.dockSlot) el.append(config.dockSlot);
  if (live) {
    el.append(transcript.el, typing.writeForm, choicesRow, dontKnow, foldBtn, openBtn, ...status.els);
    el.append(materialNote, material.urlForm, askChip, typing.inputForm, material.fileInput);
  } else el.append(transcript.el, choicesRow, ...status.els);

  // ---- 對外的功能 ----
  return {
    flashStatus,
    /** 換上一題的選項（請學習者寫的時候連同大的輸入框）。 */
    showChoices(cmd: BoardCommand, { chosen = null, wrote = null, interactive = live }: ChoiceOptions = {}): void {
      choicesRow.replaceChildren();
      const task = asksToWrite(cmd) ? String(cmd.task ?? WRITE_DEFAULT[language]) : null;
      if (interactive) setWriting(task);
      else if (task !== null) choicesRow.append(writtenAnswer(task, wrote));
      choicesRow.classList.toggle('is-readonly', !interactive);
      const onPick = (i: number): void => {
        if (cmd.about === 'next' && endsClass(optionsOf(cmd)[i], language)) config.onEnd?.();
        else config.onChoice?.(cmd, i);
      };
      choicesRow.append(...choiceButtons(cmd, { chosen, onPick: interactive ? onPick : undefined }));
      dontKnow.classList.toggle('is-shown', interactive && cmd.about === 'quiz');
      choicesFor = cmd;
      fold(false);
      onChoices(cmd);
    },
    /** 收起選項，換回一行的輸入框。 */
    hideChoices(): void {
      choicesRow.replaceChildren();
      setWriting(null);
      dontKnow.classList.remove('is-shown');
      choicesFor = null;
    },
    /** 正在等回答的那條 ask。 */
    choicesShown: (): BoardCommand | null => choicesFor,
    setTranscript: transcript.set,
    /** 換講稿並開始卡拉 OK；回傳的 mark(p) 把唸到 p（0 到 1）為止的字標起來。 */
    karaoke(text: string): (p: number) => void {
      const mark = transcript.karaoke(text);
      fold(false);
      return mark;
    },
    setStatus(text: string, options: StatusOptions = {}): void {
      if (options.waiting) fold(false);
      status.set(text, options);
    },
    setConnLost: status.setConnLost,
    /** 附上一張互動圖（按了「問老師」），游標放進現在打字的那個框。 */
    attachQuestion(question: Question): void {
      fold(false);
      setAsking(question);
      typing.focus();
    },
    /** 互動圖的數值變了或不再是互動圖：附著的是它才跟著換或收掉。 */
    refreshQuestion(question: Question): void {
      if (asking === question) setAsking(question.alive() ? question : null);
    },
    /** 收掉「附上」，已經打的字留著。 */
    stopAsking: (): void => setAsking(null),
    restoreInput: typing.putBack,
    /** 匯入成功：輸入框上方顯示「已交給老師：<檔名或網址>」；傳空字串收起。 */
    setMaterialNote(name: string): void { materialNote.textContent = name ? words.given(name) : ''; },
    /** 收起「＋」的選單。 */
    closeMenu: material.closeMenu,
  };
}
export type Dock = ReturnType<typeof createDock>;
