// 側欄與按鈕：側欄、白板目錄、查證、縮放按鈕、自動／手動、速度、教案、換老師、舉手、暫停、結束。
// 播放的速度與自動／手動、側欄開關，只有這裡能改。
import { DEFAULT_TUTOR, QUICK_REPLIES, TUTORS, tutorIn } from '../lib/shared/rules.mjs';
import { tutorFaceSvg } from '../lib/shared/tutor-face.mjs';
import { closeOnOutside, h } from './dom.js';

// 側欄開或關記在瀏覽器裡
const SIDE_KEY = 'whiteboard-tutor:side';
const SETTINGS_KEY = 'whiteboard-tutor:settings';

function loadSettings() {
  try {
    const s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
    return { manual: s.manual === true, speed: [1, 1.5, 2].includes(s.speed) ? s.speed : 1 };
  } catch {
    return { manual: false, speed: 1 };
  }
}

function saveSettings(s) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  } catch {
    // 瀏覽器不讓存時，設定只在這次開啟有效
  }
}

function tutorFace(id, color) {
  const face = h('span', { class: 'wb-tutor-face' });
  face.innerHTML = tutorFaceSvg(id, color);
  return face;
}

/**
 * 建立側欄與按鈕。config 是 createPlayer 的設定；language 是課程的語言，words、frame 是白板上與外圍的字；topLeft、topRight 是開好的空控制列，按鈕放進去；
 * isPhone() 是不是手機寬度。signal 中止時拿掉監聽與 class。回呼：
 * - onZoom(factor)、onGoTo(board)、onSide()：按了縮放、點了目錄裡的白板、開關了側欄
 * - onShowAll()、onTogglePause()：按了「全部顯示」、「暫停」或「繼續」
 * - onRaise(menu)：打開了舉手選單，menu 是要排位置的那一塊
 * - onFlash(text, ms)：要在狀態列提示一下
 */
export function createBars({ config, language, words, frame, live, root, topLeft, topRight, signal, isPhone, onZoom, onGoTo, onSide, onShowAll, onTogglePause, onRaise, onFlash }) {
  const settings = loadSettings();
  const zoomPct = h('span', { class: 'wb-zoom-pct', text: '100%' });
  const zoomOut = h('button', { 'aria-label': words.zoomOut, text: '−', onclick: () => onZoom(1 / 1.2) });
  const zoomIn = h('button', { 'aria-label': words.zoomIn, text: '+', onclick: () => onZoom(1.2) });
  const tocList = h('ol', { class: 'wb-toc-list' });
  const toc = h('div', { class: 'wb-side-group wb-toc' }, h('b', { text: frame.boards }), tocList);
  const check = h('div', { class: 'wb-check' });
  // 寬的時候排在左上角，手機寬度時收進「⋯」（setPhone）
  const zoomPill = h('div', { class: 'wb-pill wb-zoom' }, zoomOut, zoomPct, zoomIn);
  topLeft.append(...(config.lead ? [config.lead] : []), zoomPill);
  closeOnOutside(check, signal);

  // 側欄：沒有東西的組由樣式藏起標題
  const side = h('nav', { class: 'wb-side', 'aria-label': frame.side },
    ...(config.home ? [h('div', { class: 'wb-side-home' }, config.home)] : []),
    toc,
    h('div', { class: 'wb-side-group wb-side-lesson' }, h('b', { text: frame.lesson }), h('div', { class: 'wb-side-tools' }, ...(config.tools ? [config.tools] : [])), check));
  // 按鈕不放在 stage 裡：手機寬度時側欄蓋在白板上，按鈕要留在側欄上面
  const sideBtn = h('button', { type: 'button', class: 'wb-side-btn', onclick: () => {
    setSide(!sideOpen, true);
    onSide();
  } });
  sideBtn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="15" rx="3"/><path d="M9.5 4.5v15"/></svg>';
  let sideOpen = false;
  let warning = '';
  function labelSideBtn() {
    const label = sideOpen ? frame.closeSide : frame.openSide;
    sideBtn.setAttribute('aria-label', warning ? frame.withWarning(label, warning) : label);
    sideBtn.setAttribute('aria-expanded', String(sideOpen));
    sideBtn.title = warning;
    sideBtn.classList.toggle('has-warning', warning !== '');
  }
  /** 寬的時候照上次的選擇，沒有紀錄就打開。 */
  function sideAtFirst() {
    try {
      return localStorage.getItem(SIDE_KEY) !== '0';
    } catch {
      return true; // 瀏覽器不讓讀時照沒有紀錄
    }
  }
  /** byLearner：學習者自己開關的才記住，手機寬度不記。 */
  function setSide(open, byLearner = false) {
    if (!open && side.contains(document.activeElement)) sideBtn.focus();
    sideOpen = open;
    root.classList.toggle('wb-side-open', open);
    side.inert = !open;
    labelSideBtn();
    if (!byLearner || isPhone()) return;
    try {
      localStorage.setItem(SIDE_KEY, open ? '1' : '0');
    } catch {
      // 存不了就只在這次開啟有效
    }
  }

  const modeBtns = { auto: h('button', { 'data-mode': 'auto', text: words.auto }), manual: h('button', { 'data-mode': 'manual', text: words.manual }) };
  const speedBtns = [1, 1.5, 2].map((v) => h('button', { 'data-speed': String(v), text: `${v}x` }));
  const blueprintBtn = h('button', { class: 'wb-btn wb-blueprint-btn', text: words.plan, onclick: () => openBlueprint() });
  // 視窗窄於 900px 時，自動／手動、速度、教案收進「⋯」選單；寬的時候選單攤開、「⋯」藏起來（CSS 決定）
  const moreMenu = h('div', { class: 'wb-more-menu' },
    h('div', { class: 'wb-pill wb-mode' }, modeBtns.auto, modeBtns.manual),
    h('div', { class: 'wb-pill wb-speed' }, ...speedBtns),
    blueprintBtn);
  const moreBtn = h('button', { class: 'wb-btn wb-more-btn', text: '⋯', onclick: () => more.classList.toggle('is-open') });
  const more = h('div', { class: 'wb-more' }, moreMenu, moreBtn);
  closeOnOutside(more, signal);
  topRight.append(more);
  const showAllBtn = h('button', { class: 'wb-btn wb-showall', text: words.showAll, onclick: () => onShowAll() });
  const endBtn = h('button', { class: 'wb-btn wb-end', text: words.end, onclick: () => config.onEnd?.() });
  topRight.append(live ? endBtn : showAllBtn);
  const pauseBtn = h('button', { class: 'wb-btn wb-pause', text: words.pause, onclick: () => onTogglePause() });

  // 三個快速回應收進右下角的「舉手」：點了才展開，選了就送出並收起
  const quickRow = h('div', { class: 'wb-quick' }, ...QUICK_REPLIES[language].map((t) => h('button', { text: t, onclick: () => {
    raise.classList.remove('is-open');
    config.onQuick?.(t);
  } })));
  // 介面可以是另一種語言：舉手和換老師這兩塊標上課程的語言，player.css 照它排英文
  const raise = h('div', { class: 'wb-raise', lang: language }, quickRow, h('button', { class: 'wb-btn wb-raise-btn', text: words.raise, onclick: () => {
    if (raise.classList.toggle('is-open')) onRaise(quickRow);
  } }));

  // 換老師：左下角頭像，點了展開清單；換了下一回合生效。名字和示範句是學習者打的字，只用 textContent 放
  let tutors = config.tutors ?? TUTORS;
  const tutorList = h('div');
  const pickTutor = (run) => () => {
    tutorBox.classList.remove('is-open');
    run();
  };
  const tutorRow = (tutor) => {
    const t = tutorIn(tutor, language);
    const option = h('button', { class: 'wb-tutor-option', 'data-tutor': t.id, onclick: pickTutor(() => config.onTutor?.(t.id)) },
      tutorFace(t.id, t.color), h('span', {}, h('b', { text: t.name }), h('i', { text: t.style }), h('small', { text: t.line })));
    const edit = t.mine && config.onEditTutor
      ? [h('button', { class: 'wb-tutor-edit', text: words.edit, 'aria-label': `${words.edit} ${t.name}`, onclick: pickTutor(() => config.onEditTutor(t.id)) })]
      : [];
    return h('div', { class: 'wb-tutor-row' }, option, ...edit);
  };
  const tutorBtn = h('button', { class: 'wb-tutor-btn', 'aria-label': words.tutor, title: words.tutor, onclick: () => tutorBox.classList.toggle('is-open') });
  const tutorBox = h('div', { class: 'wb-tutor', lang: language }, h('div', { class: 'wb-tutor-menu' }, h('div', { class: 'wb-tutor-head', text: words.tutor }), h('div', { class: 'wb-tutor-hint', text: words.tutorHint }), tutorList), tutorBtn);
  closeOnOutside(tutorBox, signal);
  const panelText = h('pre');
  const panelClose = h('button', { class: 'wb-btn wb-panel-close', text: words.close, onclick: () => closeBlueprint() });
  const panel = h('div', { class: 'wb-panel', role: 'dialog', 'aria-label': words.plan }, panelClose, panelText);

  const tocEntries = new Map(); // 白板名稱 → 目錄裡的那一項
  const menus = { check, raise, more, tutor: tutorBox };
  /** 查證的警告收在側欄裡，所以側欄按鈕上也要看得出來。 */
  function markSide(text = '') {
    warning = text;
    labelSideBtn();
  }
  function renderSettings() {
    modeBtns.auto.classList.toggle('is-on', !settings.manual);
    modeBtns.manual.classList.toggle('is-on', settings.manual);
    speedBtns.forEach((b) => b.classList.toggle('is-on', Number(b.dataset.speed) === settings.speed));
  }
  modeBtns.auto.addEventListener('click', () => { settings.manual = false; saveSettings(settings); renderSettings(); });
  modeBtns.manual.addEventListener('click', () => { settings.manual = true; saveSettings(settings); renderSettings(); });
  speedBtns.forEach((b) => b.addEventListener('click', () => { settings.speed = Number(b.dataset.speed); saveSettings(settings); renderSettings(); }));

  async function openBlueprint() {
    let text;
    try {
      text = await config.loadBlueprint();
    } catch {
      // 取教案失敗（server 停了或出錯）：不開浮層，用介面固定文字裡最接近的提示請學習者再按一次
      onFlash(frame.failed, 3000);
      return;
    }
    panelText.textContent = text ?? words.planMissing;
    panel.classList.add('is-open');
    panelClose.focus();
  }
  function closeBlueprint() {
    panel.classList.remove('is-open');
    // 視窗窄的時候「教案」收在「⋯」裡，選單可能已經收起
    (blueprintBtn.checkVisibility() ? blueprintBtn : moreBtn).focus();
  }

  // 上面蓋著對話框時，Esc 是收那一個
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && panel.classList.contains('is-open') && !document.querySelector('dialog[open]')) closeBlueprint();
  }, { signal });
  signal.addEventListener('abort', () => root.classList.remove('wb-side-open'));

  // ---- 對外的功能 ----
  /** 在目錄加一塊白板；已經有的不重複加。 */
  function addBoard(board, title) {
    if (tocEntries.has(board)) return;
    const entry = h('li', {}, h('button', { text: title, onclick: () => {
      uncover(); // 側欄蓋在白板上，不收起會蓋住剛跳到的白板
      if (config.onTocJump?.(board)) return;
      onGoTo(board);
    } }));
    tocEntries.set(board, entry);
    tocList.append(entry);
  }
  /** 從目錄拿掉一塊白板。 */
  function dropBoard(board) {
    tocEntries.get(board).remove();
    tocEntries.delete(board);
  }
  /** 改縮放按鈕中間的百分比。 */
  const setZoom = (percent) => { zoomPct.textContent = `${percent}%`; };
  /** 換到或離開手機寬度：縮放按鈕搬進或搬出「⋯」，側欄換回那個寬度一開始的樣子（手機寬度一律收起）。 */
  function setPhone(phone) {
    if (phone) moreMenu.prepend(zoomPill);
    else topLeft.append(zoomPill);
    setSide(!phone && sideAtFirst());
  }
  /** 收起蓋在白板上的側欄（只有手機寬度會蓋著）；回傳有沒有收。 */
  function uncover() {
    if (!isPhone() || !sideOpen) return false;
    setSide(false);
    return true;
  }
  /** 收起打開的選單；names 是 check、raise、more、tutor 裡的幾個，沒給就全部。 */
  function closeMenus(names = Object.keys(menus)) {
    for (const name of names) menus[name].classList.remove('is-open');
  }
  /** 換目前的老師頭像；清單裡沒有這位就顯示文老師。 */
  function setTutor(id) {
    const t = tutorIn(tutors.find((x) => x.id === id) ?? TUTORS.find((x) => x.id === DEFAULT_TUTOR), language);
    tutorBtn.dataset.tutor = t.id;
    tutorBtn.replaceChildren(tutorFace(t.id, t.color), h('span', { class: 'wb-tutor-name', text: t.name }));
    for (const o of tutorList.querySelectorAll('.wb-tutor-option')) o.classList.toggle('is-on', o.dataset.tutor === t.id);
  }
  /** 換老師清單；trouble 是自訂老師現在不能用的原因，寫在清單上面，也不能新增。 */
  function setTutors(list, trouble = '') {
    tutors = list;
    const why = trouble ? [h('p', { class: 'wb-tutor-trouble', role: 'alert', text: trouble })] : [];
    const add = config.onEditTutor ? [h('button', { class: 'wb-tutor-new', text: words.addTutor, onclick: pickTutor(() => config.onEditTutor(null)) })] : [];
    if (trouble) for (const b of add) b.disabled = true;
    tutorList.replaceChildren(...why, ...tutors.map(tutorRow), ...add);
    if (tutorBtn.dataset.tutor) setTutor(tutorBtn.dataset.tutor);
  }
  /** 目前老師的編號；不改任何東西。 */
  const tutor = () => tutorBtn.dataset.tutor;
  /** 換側欄裡的查證標示：查過的列出來源，沒查過或只查過部分時說出來，側欄按鈕上也看得到。 */
  function setWebCheck(mark) {
    check.replaceChildren();
    check.classList.remove('is-open', 'is-warning');
    if (!mark) return markSide();
    const text = { none: frame.notChecked, partial: frame.partlyChecked, verified: frame.sources(mark.sources.length) }[mark.status];
    check.classList.toggle('is-warning', mark.status !== 'verified');
    markSide(mark.status === 'verified' ? '' : text);
    if (!mark.sources.length) return check.append(h('span', { class: 'wb-btn', text }));
    const list = h('ul', { class: 'wb-check-list' }, ...mark.sources.map((url) => h('li', {}, h('a', { href: url, target: '_blank', rel: 'noopener noreferrer', text: url }))));
    check.append(h('button', { class: 'wb-btn', text, onclick: () => check.classList.toggle('is-open') }), list);
  }
  /** 換暫停按鈕的字。 */
  const setPaused = (paused) => { pauseBtn.textContent = paused ? words.resume : words.pause; };
  /** 學習者現在選的 {speed, manual}；不改任何東西。 */
  const pace = () => ({ ...settings });

  setTutors(tutors);
  setTutor(DEFAULT_TUTOR);
  setWebCheck(config.webCheck ?? null);
  renderSettings();
  // 複習包一開始就列出全部白板
  for (const { board, title } of config.boardList ?? []) addBoard(board, title);

  return { side, sideBtn, pauseBtn, raise, tutorBox, panel, addBoard, dropBoard, setZoom, setPhone, uncover, closeMenus, setTutor, setTutors, tutor, setWebCheck, setPaused, pace };
}
