// 播放器的組裝：建立白板區、內容、播放順序、作答面板、側欄與按鈕、點段落發問，把它們接起來。
// 播放器不連網路：首頁與 web/src/boards 的兩個網頁負責連 server 或讀內嵌資料。
import { DEFAULT_LANGUAGE, isQuestionNote, type Language } from '../shared/rules.ts';
import { createDock } from './dock/index.ts';
import { h } from './dom.ts';
import { createInk } from './ink/index.ts';
import { listenKeys } from './keys.ts';
import { createPlayback } from './playback/index.ts';
import { createSide } from './side/index.ts';
import { frameWords, lessonWords } from './texts.ts';
import type { Player, PlayerConfig } from './types.ts';
import { createAsk } from './view/ask.ts';
import { createView } from './view/index.ts';

export type { Player, PlayerConfig } from './types.ts';

/** 每秒講幾個字、寫幾個字。英文算字母，念完同樣的意思大約是中文的三倍。 */
const SPEED: Record<Language, { cps: number; wcps: number }> = { 'zh-Hant': { cps: 6, wcps: 16 }, en: { cps: 16, wcps: 40 } };
/** 網址上的速度參數（每秒幾個字）；沒給或不合格就用預設。 */
function speedParam(name: string, normal: number): number {
  const n = Number(new URLSearchParams(location.search).get(name));
  return n > 0 ? n : normal;
}

/** 建立播放器，馬上放進容器。 */
export function createPlayer(config: PlayerConfig): Player {
  const live = config.mode === 'live';
  const { language = DEFAULT_LANGUAGE, frameLanguage = language } = config;
  const words = lessonWords(language);
  const frame = frameWords(frameLanguage);
  const root = config.root ?? document.body;
  const life = new AbortController(); // destroy 時各塊一起收拾，掛在 window、document 上的監聽也一次拿掉
  const { signal } = life;
  let ended = false;
  const isEnded = (): boolean => ended;

  // 控制列與底部面板先開好空的，白板區要量它們
  const stage = h('div', { class: 'wb-stage' }); // 側欄打開時整個往右移；它有 transform，裡面 fixed 的東西都以它為準
  const topLeft = h('div', { class: 'wb-top-left' });
  const topRight = h('div', { class: 'wb-top-right' });
  const dockEl = h('div', { class: 'wb-dock' });

  const view = createView({
    followLabel: words.follow, root, stage, topLeft, topRight, dock: dockEl, signal,
    playingTurn: () => playback.turn(),
    onBoard: (board, title) => side.addBoard(board, title),
    onBoardGone: (board) => side.dropBoard(board),
    onZoom: (percent) => side.setZoom(percent),
    onPhone: (phone) => side.setPhone(phone),
    // 鏡頭自己移走時選單收起；學習者自己捲動、縮放時跟著那一塊走
    onMove: (away) => (away ? ask.close() : ask.move()),
    onRearrange: () => ink.relayout(),
    onPress() {
      side.closeMenus(['raise']);
      return side.uncover();
    },
    onTap: (at) => ask.tap(at),
    onHover: (at) => ask.hover(at),
  });
  const side = createSide({
    config, language, words, frame, live, root, topLeft, topRight, signal,
    isPhone: view.isPhone,
    onZoom: view.zoomText,
    onGoTo: view.goTo,
    onSide: () => view.resize({ bySide: true }),
    onShowAll: () => playback.flush(),
    onTogglePause: () => playback.togglePause(),
    onRaise: view.clearDock,
    onFlash: (text, ms) => dock.flashStatus(text, ms),
  });
  const dock = createDock({
    el: dockEl, config, language, hintLanguage: frameLanguage, words, frame, live, signal, isEnded,
    // 題目後面還寫了今日重點或標了別處時，鏡頭在那裡；要作答了，回到這回合的題目
    onChoices({ turn }) {
      const question = ink.find((cmd) => isQuestionNote(cmd) && cmd.turn === turn);
      if (question) view.follow(question.el);
    },
  });
  const ask = createAsk({
    words, signal,
    enabled: () => live && !ended,
    area: view.area,
    targetOf: (el) => ink.find((cmd) => cmd.id === el.dataset.id)?.target() ?? null,
    onAsk: (target, text) => config.onItem?.(target, text),
  });
  const ink = createInk({
    language, words, view, live, signal, isEnded,
    wcps: speedParam('wcps', SPEED[language].wcps),
    speed: () => side.pace().speed,
    pictures: config.assets,
    frameNonce: config.frameNonce,
    onWidget: () => ask.move(),
    onWidgetEnter: () => ask.hover(null),
    // 隔離框裡的按下不會傳到白板頁：打開的選單在這裡收
    onWidgetTouch() {
      side.closeMenus();
      side.uncover();
      dock.closeMenu();
      ask.close();
    },
    onQuestion: dock.attachQuestion,
    onQuestionChange: dock.refreshQuestion,
  });
  const playback = createPlayback({
    ink, view, dock, live, signal,
    cps: speedParam('cps', SPEED[language].cps),
    pace: side.pace,
    chosen: config.chosen,
    wrote: config.wrote,
    onProgress: (count) => config.onProgress?.(count),
    onIdle: (last) => config.onIdle?.(last),
    onPaused: side.setPaused,
  });

  root.classList.add('wb-root');
  root.classList.toggle('is-live', live);
  stage.append(view.el, topLeft, topRight, side.pauseBtn, view.followBtn, dockEl, side.panel);
  if (live) stage.append(side.raise, ask.el, side.tutorBox);
  root.append(side.sideBtn, side.el, stage);
  // 點到面板會照 closeOnOutside 收起選單；用鍵盤走進來也要收，選單才不會蓋著正在寫的字
  dockEl.addEventListener('focusin', () => side.closeMenus(['more']));
  listenKeys({ root, signal, foreign: [config.home, config.lead, config.tools, config.dockSlot], onStep: playback.step });
  view.resize();

  /** 下課，或下課沒送成功而恢復上課：會收起或放回占位、解除暫停、收起選單。 */
  function setEnded(v: boolean): void {
    ended = v;
    root.classList.toggle('is-ended', v);
    if (!v) return ink.restorePlaceholders();
    dock.stopAsking();
    ink.dropPlaceholders();
    // 下課後暫停鈕藏起來，先解除暫停，否則收尾回合永遠播不出來、也沒有鈕能按繼續
    playback.setPaused(false);
    ask.close();
    side.closeMenus(['raise', 'tutor']);
  }
  function destroy(): void {
    life.abort();
    for (const el of [side.sideBtn, side.el, stage]) el.remove();
    root.classList.remove('wb-root', 'is-live', 'is-ended');
  }

  const { enqueue, flush, restore, fastForwardTo, isBusy } = playback;
  const { showChoices, hideChoices, choicesShown, setTranscript, setStatus, setConnLost, flashStatus } = dock;
  const { restoreInput, stopAsking, setMaterialNote } = dock;
  const { setTutor, setTutors, tutor, setWebCheck } = side;
  return {
    enqueue, flush, restore, fastForwardTo, isBusy,
    showChoices, hideChoices, choicesShown, setTranscript, setStatus, setConnLost, flashStatus, restoreInput, stopAsking, setMaterialNote,
    setTutor, setTutors, tutor, setWebCheck,
    setAsset: ink.setAsset, setEnded, destroy,
  };
}
