// 播放器的組裝：建立白板區、內容、播放順序、作答面板、側欄與按鈕、點段落發問，把它們接起來。
// player/ 的各檔跟 lib/shared 的共用模組、一個外掛串在同一個 <script> 裡（lib/player/page.mjs）。
// 播放器不連網路：即時外掛負責連 server，複習外掛讀內嵌資料。
import { DEFAULT_LANGUAGE, isQuestionNote } from '../lib/shared/rules.mjs';
import { h } from './dom.js';
import { frameWords, lessonWords } from './texts.js';
import { createView } from './view.js';
import { createAsk } from './ask.js';
import { createInk } from './ink.js';
import { createPlayback } from './playback.js';
import { createDock } from './dock.js';
import { createBars } from './bars.js';

/** 每秒講幾個字、寫幾個字。英文算字母，念完同樣的意思大約是中文的三倍。 */
const SPEED = { 'zh-Hant': { cps: 6, wcps: 16 }, en: { cps: 16, wcps: 40 } };

/** 網址上的速度參數（每秒幾個字）；沒給或不合格就用預設。 */
const speedParam = (name, normal) => {
  const n = Number(new URLSearchParams(location.search).get(name));
  return n > 0 ? n : normal;
};

/**
 * 建立播放器。config：
 * - mode：'live' 或 'review'
 * - language：課程的語言，白板上的字與老師名字用它；frameLanguage：介面的語言，外圍的側欄與提示用它，沒給就跟課程一樣。都沒給是中文
 * - chosen、wrote：每回合被選的選項、學習者自己寫的內容（review）
 * - assets：已知的插圖狀態 {key: {status, src?}}（review 內嵌；live 由外掛呼叫 setAsset 更新）
 * - loadBlueprint()：回傳 Promise<教案文字或 null>；取不到時 reject
 * - onChoice(cmd, index)、onQuick(text)、onChat(text, {forTurn?})、onItem(target, text)、onEnd()：即時外掛送事件；target 是 {board, id, excerpt}
 * - onChat、onAsk、onMaterialFile、onMaterialUrl 帶的 forTurn：老師請學習者自己寫時，從那個框送出才有，是回答哪一回合
 * - onAsk({text, target, values, state, forTurn?}, {inputText, reattach})：互動圖的「問老師」；送出失敗時用 inputText 放回輸入的字、呼叫 reattach() 放回「附上」
 * - onTutor(id)：學習者在左下角換老師
 * - tutors：一開始的老師清單（TutorView[]），沒給就是內建的；之後用 setTutors 換
 * - onEditTutor(id | null)：給了才在老師選單的自訂老師旁放「修改」、最後放「＋ 自訂老師」；null 是新增
 * - onMaterialFile(file, text, {forTurn?})、onMaterialUrl(url, text, {forTurn?})：匯入教材（已先照共用規則擋過格式與大小）
 * - onIdle(lastCmd)：佇列播完時呼叫
 * - boardList：一開始就列在白板目錄的白板 [{board, title}]（review）
 * - onTocJump(board)：點目錄時先問外掛；回傳 true 表示外掛處理了
 * - webCheck：查證標示 {status: 'verified'|'partial'|'none', sources: 網址[]}，null 不顯示；之後用 setWebCheck 換
 * - root：放播放器的容器，要跟視窗一樣大；沒給就是整個頁面
 * - home、lead、tools、dockSlot：外面自己畫的元素，分別放在側欄最上面、側欄按鈕右邊、側欄「這堂課」那一組、底部面板最上面
 * - onProgress(count)：學習者看到第幾條了（從第一條算起的條數）；restore 還原的也算
 * - 沒給 onMaterialFile 與 onMaterialUrl 時不放匯入教材的「＋」
 */
export function createPlayer(config) {
  const live = config.mode === 'live';
  const { language = DEFAULT_LANGUAGE, frameLanguage = language } = config;
  const words = lessonWords(language);
  const frame = frameWords(frameLanguage);
  const root = config.root ?? document.body;
  const life = new AbortController(); // destroy 時各塊一起收拾，掛在 window、document 上的監聽也一次拿掉
  const { signal } = life;
  let ended = false;
  const isEnded = () => ended;

  // 控制列與底部面板先開好空的，白板區要量它們
  const stage = h('div', { class: 'wb-stage' }); // 側欄打開時整個往右移；它有 transform，裡面 fixed 的東西都以它為準
  const topLeft = h('div', { class: 'wb-top-left' });
  const topRight = h('div', { class: 'wb-top-right' });
  const dockEl = h('div', { class: 'wb-dock' });

  const view = createView({
    words, root, stage, topLeft, topRight, dock: dockEl, signal,
    playingTurn: () => playback.turn(),
    onBoard: (board, title) => bars.addBoard(board, title),
    onBoardGone: (board) => bars.dropBoard(board),
    onZoom: (percent) => bars.setZoom(percent),
    onPhone: (phone) => bars.setPhone(phone),
    // 鏡頭自己移走時選單收起；學習者自己捲動、縮放時跟著那一塊走
    onMove: (away) => (away ? ask.close() : ask.move()),
    onRearrange: () => ink.relayout(),
    onPress() {
      bars.closeMenus(['raise']);
      return bars.uncover();
    },
    onTap: (at) => ask.tap(at),
    onHover: (at) => ask.hover(at),
  });
  const bars = createBars({
    config, language, words, frame, live, root, topLeft, topRight, signal,
    isPhone: () => view.area().phone,
    onZoom: (factor) => view.zoomText(factor),
    onGoTo: (board) => view.goTo(board),
    onSide: () => view.resize({ bySide: true }),
    onShowAll: () => playback.flush(),
    onTogglePause: () => playback.togglePause(),
    onRaise: (menu) => view.clearDock(menu),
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
    pace: bars.pace,
    assets: config.assets,
    frameNonce: config.frameNonce,
    onWidget: () => ask.move(),
    onWidgetEnter: () => ask.hover(null),
    // 隔離框裡的按下不會傳到白板頁：打開的選單在這裡收
    onWidgetTouch() {
      bars.closeMenus();
      bars.uncover();
      dock.closeMenu();
      ask.close();
    },
    onQuestion: (question) => dock.attachQuestion(question),
    onQuestionChange: (question) => dock.refreshQuestion(question),
  });
  const playback = createPlayback({
    ink, view, dock, live, signal,
    cps: speedParam('cps', SPEED[language].cps),
    pace: bars.pace,
    chosen: config.chosen,
    wrote: config.wrote,
    onProgress: (count) => config.onProgress?.(count),
    onIdle: (last) => config.onIdle?.(last),
    onPaused: (paused) => bars.setPaused(paused),
  });

  root.classList.add('wb-root');
  root.classList.toggle('is-live', live);
  stage.append(view.el, topLeft, topRight, bars.pauseBtn, view.followBtn, dockEl, bars.panel);
  if (live) stage.append(bars.raise, ask.el, bars.tutorBox);
  root.append(bars.sideBtn, bars.side, stage);
  // 點到面板會照 closeOnOutside 收起選單；用鍵盤走進來也要收，選單才不會蓋著正在寫的字
  dockEl.addEventListener('focusin', () => bars.closeMenus(['more']));
  // ---- 按鍵 ----
  // 不用 :focus-visible 判斷：滑鼠點過按鈕之後一按鍵，瀏覽器就把它算成鍵盤的焦點
  let tabbed = false;
  window.addEventListener('pointerdown', () => { tabbed = false; }, { signal, capture: true });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') tabbed = true;
    if (e.key !== ' ' && e.key !== 'ArrowRight') return;
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    // 用 Tab 走到按鈕上時，空白鍵是按那個按鈕；滑鼠點過的按鈕不算，空白鍵照樣是跳過
    if (e.key === ' ' && tabbed && t instanceof Element && t.matches('button, a')) return;
    // 播放器外面的對話框、放進來的 home、lead、tools 與 dockSlot：按鍵歸它們自己
    if (t instanceof Element && t !== document.body && (!root.contains(t) || [config.home, config.lead, config.tools, config.dockSlot].some((el) => el?.contains(t)))) return;
    e.preventDefault();
    playback.step();
  }, { signal });
  view.resize();

  /** 下課，或下課沒送成功而恢復上課：會收起或放回占位、解除暫停、收起選單。 */
  function setEnded(v) {
    ended = v;
    root.classList.toggle('is-ended', v);
    if (!v) return ink.restorePlaceholders();
    dock.stopAsking();
    ink.dropPlaceholders();
    // 下課後暫停鈕藏起來，先解除暫停，否則收尾回合永遠播不出來、也沒有鈕能按繼續
    playback.setPaused(false);
    ask.close();
    bars.closeMenus(['raise', 'tutor']);
  }
  /** 拿掉整個播放器：停掉播放、計時與監聽，之後不再呼叫任何 config 的函式。 */
  function destroy() {
    life.abort();
    for (const el of [bars.sideBtn, bars.side, stage]) el.remove();
    root.classList.remove('wb-root', 'is-live', 'is-ended');
  }

  const { enqueue, flush, restore, fastForwardTo, isBusy } = playback;
  const { showChoices, hideChoices, choicesShown, setTranscript, setStatus, setConnLost, flashStatus, restoreInput, stopAsking, setMaterialNote } = dock;
  const { setTutor, setTutors, tutor, setWebCheck } = bars;
  return {
    enqueue, flush, restore, fastForwardTo, isBusy,
    showChoices, hideChoices, choicesShown, setTranscript, setStatus, setConnLost, flashStatus, restoreInput, stopAsking, setMaterialNote,
    setTutor, setTutors, tutor, setWebCheck,
    setAsset: ink.setAsset, setEnded, destroy,
  };
}
