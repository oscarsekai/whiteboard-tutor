// 白板區：白板與欄位、三欄／兩欄／一欄、列對齊、鏡頭、縮放、拖曳、滾輪、跟隨與「跟我來」。
// 鏡頭的位置與縮放、有沒有在跟著老師、是不是手機寬度，都只有這裡能改。計算在 layout.js。
import { h } from './dom.ts';
import { COLUMNS, FIT_W, ITEM_GAP, PHONE_MAX, arrangement, boardX, menuLift, scaleToFollow, rowMargins, sheetSpots } from './layout.js';

// main 與 visual 按回合排成一列一列
const ROW_COLUMNS = ['main', 'visual'];
const SHEET_PAD_BOTTOM = 40;
const TITLE_H = 48;
// 學習者上下捲時難免左右偏一點：偏不到這麼多，開關側欄時仍算沒有左右移開過
const DRIFT = 40;
// 捲動或縮放時，內容每一邊至少有這麼多留在畫面裡
const KEEP = 60;
// 上面少留一點：往下讀時板書本來就會一行一行捲上去
const KEEP_TOP = 20;
// 按鈕放大時行首離畫面左緣多遠；底部面板的字最多跟著大到幾倍
const TEXT_MARGIN = 12;
const TEXT_MAX = 1.5;

/**
 * 建立白板區。words 是白板上的字；root 掛排法的 class；stage 是側欄以外的整個畫面，topLeft、topRight、dock 是蓋在白板上的控制列與底部面板，
 * 只用來量可視範圍。全部放進頁面之後要呼叫一次 resize()。signal 中止時自己拿掉監聽與 class。回呼：
 * - playingTurn()：正在播哪一回合
 * - onBoard(board, title)、onBoardGone(board)：多了、拿掉一塊白板
 * - onZoom(percent)、onPhone(phone)：縮放變了；換到或離開手機寬度（一開始也會呼叫）
 * - onMove(away)：鏡頭或內容動了；away 是移到別處，滑鼠下面已經是別的內容
 * - onRearrange()：換了排法，文字可能重新折行
 * - onPress()：在白板上按下；回傳 true 表示只是收起東西，不開始拖曳
 * - onTap(target)、onHover(target)：點了一下、滑過；移出白板區時 target 是 null
 */
export function createView({ words, root, stage, topLeft, topRight, dock, signal, playingTurn, onBoard, onBoardGone, onZoom, onPhone, onMove, onRearrange, onPress, onTap, onHover }) {
  const world = h('div', { class: 'wb-world' });
  const shade = h('div', { class: 'wb-top-shade' });
  const viewport = h('div', { class: 'wb-viewport' }, world, shade);
  const followBtn = h('button', { class: 'wb-btn wb-follow', text: words.follow, onclick: () => followMe() });
  const sheets = new Map(); // 白板名稱 → {el, cols, left, top, name, rows, rowTurn, notesHeight?}
  const stageLeft = () => stage.getBoundingClientRect().left;
  const width = () => viewport.clientWidth;

  // ---- 排版 ----
  let phone = null; // 第一次 resize 才知道
  let arranged = '';
  const shape = () => arrangement(width(), phone);
  const hasNotes = (board) => (sheets.get(board)?.cols.notes.childElementCount ?? 0) > 0;
  /** 換到或離開手機寬度。 */
  function checkPhone() {
    const now = window.matchMedia(`(max-width: ${PHONE_MAX}px)`).matches;
    if (now === phone) return;
    phone = now;
    root.classList.toggle('is-phone', now);
    onPhone(now);
  }
  /** 照白板區的寬度決定排法；排法或一欄的寬度換了就馬上重排，回傳有沒有換。 */
  function arrange() {
    const now = shape();
    const key = JSON.stringify(now);
    if (key === arranged) return false;
    arranged = key;
    root.classList.toggle('is-notes-top', now.notesOnTop);
    root.classList.toggle('is-one-column', now.oneColumn);
    root.style.setProperty('--wb-question-width', `${now.questionWidth}px`);
    for (const sp of sheets.values()) {
      layoutRows(sp);
      sp.notesHeight = sp.cols.notes.offsetHeight;
    }
    layoutSheets();
    onRearrange();
    return true;
  }
  /** 一塊白板裡的列對齊（rowMargins）；元素長高（字型載入、圖換上、改寫）時整塊重排。 */
  function layoutRows(sp) {
    const lists = ROW_COLUMNS.map((c) => [...sp.cols[c].children].filter((el) => el.dataset.row !== undefined));
    const [main, visual] = lists.map((list) => list.map((el) => ({ row: Number(el.dataset.row), height: el.offsetHeight, question: isQuestion(el) })));
    const margins = rowMargins({ main, visual }, sp.rows, shape().oneColumn);
    ROW_COLUMNS.forEach((c, k) => lists[k].forEach((el, i) => { el.style.marginTop = `${margins[c][i]}px`; }));
  }
  /** 白板長高或變寬（寫了今日重點）時重排；鏡頭所在的白板被推動時，鏡頭跟著平移，畫面上看起來不動。 */
  function layoutSheets() {
    const list = [...sheets.values()];
    const spots = sheetSpots(list.map(({ el }) => ({ width: el.offsetWidth, height: el.offsetHeight })));
    list.forEach((sp, i) => {
      const { left, top } = spots[i];
      if (sp.left === left && sp.top === top) return;
      if (sp.name === camBoard) shiftCamera(-(left - sp.left) * cam.s, -(top - sp.top) * cam.s);
      Object.assign(sp, { left, top });
      sp.el.style.left = `${left}px`;
      sp.el.style.top = `${top}px`;
    });
  }
  function ensureSheet(name, title) {
    let sp = sheets.get(name);
    if (sp) return sp;
    const cols = Object.fromEntries(Object.keys(COLUMNS).map((c) => [c, h('div', { class: `wb-col wb-${c}`, 'data-column': c })]));
    const el = h('section', { class: 'wb-space', 'data-board': name }, h('header', { class: 'wb-space-title', text: title }), ...Object.values(cols));
    world.append(el);
    sp = { el, cols, left: 0, top: 0, name, rows: 0, rowTurn: null };
    sheets.set(name, sp);
    layoutSheets();
    sheetObserver.observe(el);
    onBoard(name, title);
    return sp;
  }
  const sheetObserver = new ResizeObserver(() => {
    layoutSheets();
    stickVisuals();
    onMove(false);
  });
  /** 今日重點排在上面時，寫上去會把板書往下推；學習者自己捲到下面在看的，鏡頭跟著平移，畫面不跳。 */
  function holdBelowNotes(sp) {
    const grown = sp.cols.notes.offsetHeight - (sp.notesHeight ?? 0);
    sp.notesHeight = sp.cols.notes.offsetHeight;
    if (grown && shape().notesOnTop && followSuspendedAt !== null && sp.name === camBoard && titleTop() < safeTop() - TITLE_H * cam.s) shiftCamera(0, -grown * cam.s);
  }
  const rowObserver = new ResizeObserver((entries) => {
    const resized = new Set(entries.map((e) => sheets.get(e.target.dataset.board)).filter(Boolean));
    for (const sp of resized) {
      layoutRows(sp);
      holdBelowNotes(sp);
    }
    stickVisuals();
  });
  /** 把新的一塊放進它那一欄；這回合第一次在這塊白板放 main／visual 時，開新的一列。 */
  function insert(sp, el, { column, turn }) {
    el.dataset.board = sp.name;
    if (ROW_COLUMNS.includes(column)) {
      if (sp.rowTurn !== turn || !sp.rows) {
        sp.rows += 1;
        sp.rowTurn = turn;
      }
      el.dataset.row = String(sp.rows - 1);
    }
    // 題目先到、後面還有同一回合的板書時，板書插在題目前面
    const after = column === 'main' && !isQuestion(el) && [...sp.cols.main.children].find((c) => isQuestion(c) && c.dataset.row === el.dataset.row);
    if (after) after.before(el);
    else sp.cols[column].append(el);
    rowObserver.observe(el);
  }
  const isQuestion = (el) => el.classList.contains('is-question');
  /** 拿掉一塊沒有內容的白板，鏡頭在那裡時回到最後一塊還在的。 */
  function dropSheet(board) {
    sheets.get(board).el.remove();
    sheets.delete(board);
    onBoardGone(board);
    layoutSheets();
    const last = [...sheets.keys()].at(-1);
    if (camBoard !== board || !last) return;
    cameraToBoard(last);
    applyCamera(true);
  }

  // ---- 鏡頭：預設 100%，跟著焦點走 ----
  const cam = { x: 0, y: 0, s: 1 };
  let camBoard = null;
  let auto = { x: 0, s: 1 }; // 鏡頭上次自動對位的水平位置與縮放
  let ownScale = null; // 學習者在手機寬度時自己縮放過，之後照他的
  let followSuspendedAt = null; // 學習者自己動鏡頭時的回合；下一回合或按「跟我來」恢復跟隨
  let focus = null; // 最後一條會讓鏡頭跟隨的指令所指的元素：{el, marks, board, column, keepTop}
  let framedTurn = null; // 已經照回合開頭框法對準過的回合
  let barsBottom = 0; // 上次量到的 safeTop
  let titleYielded = false; // 這回合的框法把白板標題整個捲走了
  let pulledBack = false; // 學習者捲到底，只剩邊邊看得到
  let stageWidth = 0; // 上次排版時白板區的寬度
  function applyCamera(animate) {
    world.classList.toggle('is-moving', animate);
    if (cam.s === auto.s && cam.s <= 1) setText(1); // 鏡頭回到自動的大小，面板的字也回來
    world.style.transform = `translate(${cam.x}px, ${cam.y}px) scale(${cam.s})`;
    onZoom(Math.round(cam.s * 100));
    stickVisuals();
    onMove(animate);
    updateFollowBtn();
  }
  /**
   * 長回合的圖跟著停：板書和圖並排時，一列的板書往上捲過頭，這列的圖（同列有幾張就整組）
   * 往下移、停在可視區上緣，最多移到圖的底部對齊這列板書的底部，不蓋到下一列；最後一列最多到這塊白板內容的底部，不越過下一排的白板。
   * 這一列有題目時停在題目上面。用 CSS translate，不改版面。
   * 板書和圖不並排（窄視窗）時不移。screenBox 與 offsetTop 都不含這個位移，鏡頭照原本的位置算。
   */
  function stickVisuals() {
    const wide = !shape().oneColumn && FIT_W * cam.s <= width();
    const top = safeTop();
    for (const sp of sheets.values()) {
      const rowEnd = new Map();
      const questionTop = new Map();
      for (const el of sp.cols.main.children) {
        if (el.dataset.row === undefined) continue;
        if (isQuestion(el)) {
          questionTop.set(el.dataset.row, el.offsetTop);
          continue;
        }
        rowEnd.set(el.dataset.row, Math.max(rowEnd.get(el.dataset.row) ?? 0, el.offsetTop + el.offsetHeight));
      }
      const groups = new Map();
      for (const el of sp.cols.visual.children) {
        if (el.dataset.row === undefined) continue;
        if (!groups.has(el.dataset.row)) groups.set(el.dataset.row, []);
        groups.get(el.dataset.row).push(el);
      }
      for (const [row, els] of groups) {
        let shift = 0;
        if (wide && rowEnd.has(row)) {
          const first = els[0];
          const last = els[els.length - 1];
          // 最後一列的底線是這塊白板內容的底部（白板兩塊一排、下面可能還有一排，不能越過自己這塊）
          const end = questionTop.has(row) ? questionTop.get(row) - ITEM_GAP
            : Number(row) === sp.rows - 1 ? sp.el.offsetHeight - SHEET_PAD_BOTTOM : rowEnd.get(row);
          const room = end - (last.offsetTop + last.offsetHeight);
          // 圖的底部也不移到底部面板後面：可視區比圖矮時，寧可頂端被控制列蓋一點
          const toBottom = (safeBottom() - screenBox(last).bottom) / cam.s;
          shift = Math.max(0, Math.min((top - screenBox(first).top) / cam.s, room, toBottom));
        }
        for (const el of els) el.style.translate = shift ? `0 ${Math.round(shift)}px` : '';
      }
    }
  }
  // 頂部控制列下緣再留 8px：鏡頭對齊白板頂端時，標題列不被縮放膠囊和右上角按鈕蓋住
  const safeTop = () => Math.max(topLeft.getBoundingClientRect().bottom, topRight.getBoundingClientRect().bottom) + 8;
  /** 鏡頭所在白板的標題在畫面上的上緣；還沒有白板時 null。 */
  const titleTop = () => (sheets.has(camBoard) ? sheets.get(camBoard).top * cam.s + cam.y : null);
  let cornerMenu = null; // clearDock 收到的選單；收起時不占寬度
  function placeMenu() {
    if (!cornerMenu?.offsetWidth) return;
    cornerMenu.style.setProperty('--wb-lift', '0px');
    cornerMenu.style.setProperty('--wb-lift', `${menuLift(cornerMenu.getBoundingClientRect(), dock.getBoundingClientRect())}px`);
  }
  /**
   * 上方兩邊各自排版：左邊放不下就換行，不擠到右邊。
   * 高度或視窗大小（resized）變了之後，標題不能只被按鈕蓋住一部分：往下移到整個露出；已經整個捲走的不動。
   * 學習者自己移開的鏡頭照他放的，只有原本露出的標題會跟著移。
   */
  function fitBars({ resized = false, bySide = false } = {}) {
    const old = stageWidth;
    const anchor = sheets.has(camBoard) ? anchorAt(barsBottom) : null;
    checkPhone();
    stageWidth = stage.clientWidth;
    const rearranged = arrange();
    const before = barsBottom;
    const wasClear = before > 0 && titleTop() !== null && titleTop() >= before - 8; // 8 是 safeTop 多留的
    topLeft.style.maxWidth = `${stageWidth - topRight.offsetWidth - topLeft.offsetLeft - 26}px`; // 右側 16px，中間 10px
    barsBottom = safeTop();
    shade.style.height = `${barsBottom}px`;
    placeMenu();
    if (!before) return applyCamera(false);
    if (!resized && barsBottom === before) return;
    if (resized && sheets.has(camBoard) && (stageWidth !== old || followSuspendedAt === null)) {
      if (stageWidth !== old) rescale(old, anchor, bySide && !rearranged);
      if (followSuspendedAt === null) moveToFocus(false);
      applyCamera(false);
    }
    const top = titleTop();
    const covered = top !== null && top < barsBottom && top + TITLE_H * cam.s > 0;
    if (covered && (wasClear || followSuspendedAt === null)) {
      cam.y += barsBottom - top;
      applyCamera(!resized);
    } else {
      stickVisuals();
      updateFollowBtn();
    }
  }
  // 底部面板上緣再留 16px；面板展開選項時會變高，所以每次都量目前的實際位置
  const safeBottom = () => dock.getBoundingClientRect().top - 16;
  const targetX = (board, column) => boardX({ width: width(), phone, scale: cam.s, left: sheets.get(board).left, column, hasNotes: hasNotes(board) });
  /** 自動跟隨時的縮放；手機寬度時學習者縮放過就照他的。 */
  const followScale = (board = camBoard) => (phone && ownScale !== null ? ownScale : scaleToFollow(width(), phone, hasNotes(board)));
  /**
   * 記住畫面上高度 top 那裡是什麼：白板標題，或最上面那個還看得到的板書、圖。
   * 回傳一個函式，縮放或重排之後呼叫，把它放回控制列下緣同樣的地方。
   */
  function anchorAt(top) {
    const sp = sheets.get(camBoard);
    const inSight = titleTop() + TITLE_H * cam.s > top ? null : [...sp.el.querySelectorAll('.wb-item')]
      .map((el) => ({ el, box: screenBox(el) })).filter(({ box }) => box.bottom > top).sort((a, b) => a.box.top - b.box.top)[0];
    const where = () => (inSight ? screenBox(inSight.el).top : titleTop());
    const gap = (where() - top) / cam.s;
    return () => { cam.y += safeTop() + gap * cam.s - where(); };
  }
  /** 照現在的寬度縮放、左右對位；restore 是 anchorAt 給的。 */
  function realign(restore) {
    cam.s = followScale();
    cam.x = targetX(camBoard, focus?.board === camBoard ? focus.column : 'main');
    restore();
    auto = { x: cam.x, s: cam.s };
  }
  /**
   * 白板區從 old 換了寬度：重新縮放、對位，學習者左右移開過也一樣。
   * 自己縮放過的照同樣比例跟著縮放；keepCenter（開關側欄、排法沒變）而且不必縮放時，左右移開過的維持畫面中央的東西在中央。
   */
  function rescale(old, restore, keepCenter) {
    const zoomed = cam.s !== auto.s && !(phone && ownScale !== null);
    const panned = Math.abs(cam.x - auto.x) > DRIFT;
    const scale = followScale();
    if (!zoomed && !(keepCenter && panned && scale === cam.s)) return realign(restore);
    const k = scale / auto.s;
    cam.x = stageWidth / 2 - (old / 2 - cam.x) * k;
    auto = { x: stageWidth / 2 - (old / 2 - auto.x) * k, s: scale };
    if (zoomed) cam.s *= k;
    restore();
  }
  /** 鏡頭對齊一塊白板的頂端，還沒套用到畫面。 */
  function cameraToBoard(board, column = 'main') {
    if (!sheets.has(board)) return;
    cam.s = followScale(board);
    cam.x = targetX(board, column);
    cam.y = safeTop() - sheets.get(board).top * cam.s;
    camBoard = board;
    auto = { x: cam.x, s: cam.s };
  }
  /** 元素（或它上面的標記）照鏡頭目前的目標位置算出來的畫面方框；鏡頭還在移動時也算得對。 */
  function screenBox(el, marks) {
    let top = 0;
    let bottom = el.offsetHeight;
    let left = 0;
    let right = el.offsetWidth;
    if (marks && marks.length) {
      const base = el.getBoundingClientRect();
      const k = el.offsetWidth / (base.width || 1);
      const rects = marks.flatMap((m) => [...m.getClientRects()]);
      if (rects.length) {
        top = Math.min(...rects.map((r) => (r.top - base.top) * k));
        bottom = Math.max(...rects.map((r) => (r.bottom - base.top) * k));
        left = Math.min(...rects.map((r) => (r.left - base.left) * k));
        right = Math.max(...rects.map((r) => (r.right - base.left) * k));
      }
    }
    const sp = sheets.get(el.dataset.board);
    const ox = (sp?.left ?? 0) + el.offsetLeft;
    const oy = (sp?.top ?? 0) + el.offsetTop;
    return {
      top: (oy + top) * cam.s + cam.y,
      bottom: (oy + bottom) * cam.s + cam.y,
      left: (ox + left) * cam.s + cam.x,
      right: (ox + right) * cam.s + cam.x,
    };
  }
  /**
   * 上下超出可視區（頂部控制列與底部面板之間）時，鏡頭跟過去。
   * keepTop：比可視區還高的元素只捲到它的頂端貼齊控制列為止（剛寫上去時先看開頭）。
   */
  function revealY(box, { keepTop = false } = {}) {
    let dy = 0;
    if (box.bottom > safeBottom()) {
      dy = box.bottom - safeBottom();
      if (keepTop) dy = Math.min(dy, Math.max(0, box.top - safeTop()));
    } else if (box.top < safeTop()) dy = box.top - safeTop();
    cam.y -= dy;
    return dy !== 0;
  }
  /**
   * 白板標題被頂部控制列蓋住時，往下移到標題整個露出、焦點仍完整在可視區內，就移過去。
   * 焦點要往下捲才看得到（放不下）時不動，標題可以捲上去。
   */
  function revealTitle(board, box) {
    const hidden = safeTop() - (cam.y + sheets.get(board).el.offsetTop * cam.s);
    if (hidden > 0 && box.bottom + hidden <= safeBottom()) cam.y += hidden;
  }
  /** 鏡頭移到焦點：換白板時先對齊白板頂端；左右超出就把它的欄置中，上下照 revealY。 */
  function moveToFocus(animate) {
    if (!focus || !focus.el.isConnected) return;
    const before = `${cam.x},${cam.y},${cam.s}`;
    if (focus.board !== camBoard) cameraToBoard(focus.board, focus.column);
    else if (cam.s !== followScale()) realign(anchorAt(safeTop())); // 剛寫上今日重點：三欄一起縮進來
    const box = screenBox(focus.el, focus.marks);
    if (box.left < 0 || box.right > width()) cam.x = targetX(focus.board, focus.column);
    // 題目比白板區寬時，被標的字可能還在畫面外：把它移到中間
    const marked = focus.marks && screenBox(focus.el, focus.marks);
    if (marked && focus.column === 'question' && (marked.left < 0 || marked.right > width())) cam.x += width() / 2 - (marked.left + marked.right) / 2;
    auto = { x: cam.x, s: cam.s };
    revealY(screenBox(focus.el, focus.marks), { keepTop: focus.keepTop });
    if (!(titleYielded && framedTurn === playingTurn())) revealTitle(focus.board, screenBox(focus.el, focus.marks));
    if (`${cam.x},${cam.y},${cam.s}` !== before) applyCamera(animate);
    else updateFollowBtn();
  }
  /**
   * 「跟我來」：學習者自己移開鏡頭、而且焦點看不到任何部分時才顯示：
   * 整個離開視窗，或留在視窗內的部分整塊被底部面板、頂部控制項蓋住。
   */
  function updateFollowBtn() {
    let show = false;
    if (followSuspendedAt !== null && focus && focus.el.isConnected) {
      const b = screenBox(focus.el, focus.marks);
      const x0 = Math.max(0, b.left);
      const x1 = Math.min(width(), b.right);
      const y0 = Math.max(0, b.top);
      const y1 = Math.min(viewport.clientHeight, b.bottom);
      const covers = (r) => r.left <= x0 && r.right >= x1 && r.top <= y0 && r.bottom >= y1;
      const offset = stageLeft();
      const local = (r) => ({ left: r.left - offset, right: r.right - offset, top: r.top, bottom: r.bottom });
      show = pulledBack || x1 <= x0 || y1 <= y0 || [dock, topLeft, topRight].some((el) => covers(local(el.getBoundingClientRect())));
    }
    followBtn.classList.toggle('is-shown', show);
  }
  /**
   * 回合開頭的框法：縮放回自動跟隨的大小（followScale），這一回合第一塊板書或圖的頂端
   * 放在可視區上方兩成的位置，上一回合的結尾還露出一點；不捲到白板頂端以上。之後照 revealY 跟著長高。
   * 白板標題只有整個露出或整個捲走兩種：要捲的距離不到標題那一段時不捲，捲了就不再被 revealTitle 拉回來。
   */
  function frameTurn(el) {
    camBoard = null;
    cameraToBoard(focus.board, focus.column);
    const lead = Math.round((safeBottom() - safeTop()) * 0.2);
    const titleEl = sheets.get(focus.board).el.querySelector('.wb-space-title');
    const titleBlock = (titleEl.offsetTop + titleEl.offsetHeight + 8) * cam.s;
    const dy = screenBox(el).top - (safeTop() + lead);
    titleYielded = dy > titleBlock;
    if (titleYielded) cam.y -= dy;
  }
  /** 這回合還沒框過、而且焦點是板書欄或圖欄的板書、圖（不是標記）時，先照回合開頭的框法對準。 */
  function frameIfNewTurn(turn, el, marks) {
    if (turn === framedTurn || marks || focus.column === 'notes') return false;
    framedTurn = turn;
    frameTurn(el);
    return true;
  }
  function followMe() {
    followSuspendedAt = null;
    // 「跟我來」也回到自動跟隨的縮放
    if (cam.s !== followScale()) camBoard = null;
    moveToFocus(true);
    updateFollowBtn();
  }
  // 面板變高（展開選項）時要避開的：這一回合寫入或標記過的每個板書與圖（含最後寫入的那個），
  // 不論鏡頭跟隨時有沒有輪到它；底部優先露出，比可視區還高時頂端可以捲到控制列後面
  let touchedTurn = null;
  const touched = new Set();
  function touch(turn, el) {
    if (turn !== touchedTurn) {
      touchedTurn = turn;
      touched.clear();
    }
    touched.add(el);
  }
  /** 鏡頭立刻平移，不走 1 秒的移動動畫；動畫正在進行時，從平移後的位置接著走完。 */
  function shiftCamera(dx, dy) {
    const moving = world.classList.contains('is-moving');
    const now = new DOMMatrix(getComputedStyle(world).transform);
    cam.x += dx;
    cam.y += dy;
    if (moving) {
      world.classList.remove('is-moving');
      world.style.transform = `translate(${now.e + dx}px, ${now.f + dy}px) scale(${now.a})`;
      world.getBoundingClientRect(); // 先套用，下一行才會從這裡開始動
      world.classList.add('is-moving');
    }
    world.style.transform = `translate(${cam.x}px, ${cam.y}px) scale(${cam.s})`;
  }
  let dockWidth = 0;
  const dockObserver = new ResizeObserver(() => {
    placeMenu();
    stickVisuals();
    // 視窗變窄變寬時面板也會變：那時由 fitBars 決定位置，這裡只管面板展開
    const resized = dockWidth > 0 && dock.offsetWidth !== dockWidth;
    dockWidth = dock.offsetWidth;
    if (resized) return updateFollowBtn();
    if (followSuspendedAt !== null) return updateFollowBtn();
    const boxes = [...touched].filter((el) => el.isConnected && el.dataset.board === camBoard).map((el) => screenBox(el));
    const dy = Math.max(0, ...boxes.map((b) => b.bottom - safeBottom()));
    if (dy > 0) {
      cam.y -= dy;
      applyCamera(true);
    } else updateFollowBtn();
  });
  dockObserver.observe(dock);
  const barsObserver = new ResizeObserver(() => fitBars());
  for (const bar of [topLeft, topRight]) barsObserver.observe(bar);
  function suspendFollow() { followSuspendedAt = playingTurn(); }
  const columnOf = (el) => (isQuestion(el) ? 'question' : el.closest('.wb-col')?.dataset.column ?? 'main');
  /** 焦點：板書與圖先看開頭（keepTop），螢光筆和圈選要讓被標的字露出。 */
  const focusOn = (el, marks = null) => ({ el, marks, board: el.dataset.board, column: columnOf(el), keepTop: !marks });

  // ---- 拖曳與滾輪 ----
  let drag = null;
  viewport.addEventListener('pointerdown', (e) => {
    if (onPress() || e.button !== 0) return;
    drag = { x: e.clientX, y: e.clientY, cx: cam.x, cy: cam.y, moved: false, id: e.pointerId };
    // 按著的時候隔離框不收滑鼠，拖曳經過才不會中斷
    viewport.classList.add('is-pressed');
  });
  window.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) <= 5) return;
    if (!drag.moved) {
      drag.moved = true;
      onMove(true);
      viewport.classList.add('is-dragging');
      suspendFollow();
    }
    cam.x = drag.cx + dx;
    cam.y = drag.cy + dy;
    keepInSight();
    applyCamera(false);
  }, { signal });
  /** 放開白板；回傳是不是只點了一下、沒有拖。 */
  function release(e) {
    if (!drag || e.pointerId !== drag.id) return false;
    const tapped = !drag.moved;
    drag = null;
    viewport.classList.remove('is-dragging', 'is-pressed');
    return tapped;
  }
  window.addEventListener('pointerup', (e) => { if (release(e)) onTap(e.target); }, { signal });
  // 觸控被瀏覽器或系統手勢接走時只有 pointercancel，不會再有 pointerup；不是學習者放開的，不算點了一下
  window.addEventListener('pointercancel', release, { signal });
  viewport.addEventListener('pointermove', (e) => {
    if (!drag && e.buttons === 0) onHover(e.target);
  });
  // 滑鼠直接移到底部面板、頂部按鈕或視窗外時，白板區收不到 pointermove
  viewport.addEventListener('pointerleave', () => onHover(null));
  viewport.addEventListener('wheel', (e) => {
    e.preventDefault();
    wheel({ dx: e.deltaX, dy: e.deltaY, zoom: e.ctrlKey || e.metaKey, x: e.clientX - stageLeft(), y: e.clientY });
  }, { passive: false });
  window.addEventListener('resize', () => fitBars({ resized: true }), { signal });
  signal.addEventListener('abort', () => {
    for (const o of [dockObserver, barsObserver, sheetObserver, rowObserver]) o.disconnect();
    root.style.removeProperty('--wb-question-width');
    root.style.removeProperty('--wb-text');
    root.classList.remove('is-text-larger', 'is-phone', 'is-notes-top', 'is-one-column');
  });

  // ---- 對外的功能 ----
  /**
   * 放上一塊內容，並重新對齊那塊白板。where 是 {board, title, column, turn}：還沒有那塊白板就開一塊；已經放上的只重新對齊，where 可以不給。
   */
  function put(el, where) {
    if (!el.dataset.board) insert(ensureSheet(where.board, where.title), el, where);
    layoutRows(sheets.get(el.dataset.board));
  }
  /** 拿掉一塊內容；那塊白板空了就整塊拿掉，鏡頭在那裡時移到還在的白板。 */
  function remove(el) {
    const sp = sheets.get(el.dataset.board);
    el.remove();
    if (Object.values(sp.cols).some((col) => col.childElementCount)) layoutRows(sp);
    else dropSheet(sp.name);
  }
  /**
   * 鏡頭跟著這一塊（marks 是裡面被標的字），並記成這一回合動過的；學習者自己移開過的，到下一回合才恢復跟隨。
   * 沒給 turn 是回到先前寫好的：學習者移開的不動，也不算這一回合動過的。
   */
  function follow(el, { turn = null, marks = null } = {}) {
    if (turn === null && focus?.el === el) return;
    if (turn !== null) touch(turn, el);
    focus = focusOn(el, marks);
    if (followSuspendedAt !== null) {
      if (turn === null || turn <= followSuspendedAt) return updateFollowBtn();
      followSuspendedAt = null;
    }
    if (turn !== null && frameIfNewTurn(turn, el, marks)) {
      revealY(screenBox(el, marks), { keepTop: true });
      applyCamera(true);
      return;
    }
    moveToFocus(true);
  }
  /**
   * 還原到最後一回合 turn 的樣子，不播動畫：先照回合開頭的框法對準，再讓最後一塊 last 露出，跟邊播邊看到的一樣。
   * placed 是這回合寫上的，touched 還包含只標記過的。會改鏡頭與焦點。
   */
  function restore({ turn, placed, touched: els, last }) {
    for (const el of els) touch(turn, el);
    if (!last) return;
    const rows = placed.filter((el) => columnOf(el) !== 'notes');
    // 題目排在最下面，有別的內容時不拿它當這回合的開頭
    const opening = rows.find((el) => !isQuestion(el)) ?? rows[0];
    if (opening) {
      focus = focusOn(opening);
      frameIfNewTurn(turn, opening, null);
      camBoard = focus.board;
    }
    focus = focusOn(last);
    moveToFocus(false);
    applyCamera(false);
  }
  /** 恢復跟隨，但鏡頭先不動，等下一塊寫上去才移過去。 */
  function resume() { followSuspendedAt = null; }
  /** 跳到一塊白板的頂端，並停止跟隨。 */
  function goTo(board) {
    suspendFollow();
    cameraToBoard(board);
    applyCamera(true);
  }
  /** 鏡頭所在白板的板書左緣在畫面上的位置（畫面座標扣掉側欄）。 */
  const textLeft = () => (sheets.get(camBoard).left + COLUMNS.main[0]) * cam.s + cam.x;
  /** 一塊內容都看不到時，把最近的那一塊拉回來，露出 KEEP。 */
  function keepInSight() {
    const top = safeTop() + KEEP_TOP;
    const bottom = Math.max(top, safeBottom() - KEEP);
    const over = (low, high, from, to) => (high < from ? from - high : low > to ? to - low : 0);
    const moves = [...world.querySelectorAll('.wb-item')].map((el) => screenBox(el))
      .map((b) => ({ x: over(b.left, b.right, KEEP, width() - KEEP), y: over(b.top, b.bottom, top, bottom) }));
    if (!moves.length) return;
    const nearest = moves.reduce((a, b) => (Math.hypot(b.x, b.y) < Math.hypot(a.x, a.y) ? b : a));
    pulledBack = nearest.x !== 0 || nearest.y !== 0;
    cam.x += nearest.x;
    cam.y += nearest.y;
  }
  /** 底部面板的字放大到幾倍。 */
  function setText(k) {
    root.style.setProperty('--wb-text', String(k));
    root.classList.toggle('is-text-larger', k > 1);
  }
  /** 按鈕縮放 f 倍，並停止跟隨：原本看得到行首的，放大後行首還在畫面裡；底部面板的字跟著大。 */
  function zoomText(f) {
    const atLeft = sheets.has(camBoard) && textLeft() >= 0;
    zoom(f);
    if (atLeft && textLeft() < TEXT_MARGIN) cam.x += TEXT_MARGIN - textLeft();
    setText(Math.min(TEXT_MAX, Math.max(1, cam.s)));
    applyCamera(false);
  }
  /** 以 (cx, cy) 為中心縮放 f 倍（沒給就是白板區正中央），並停止跟隨。 */
  function zoom(f, cx = width() / 2, cy = viewport.clientHeight / 2) {
    const s = Math.min(3, Math.max(0.1, cam.s * f));
    cam.x = cx - ((cx - cam.x) / cam.s) * s;
    cam.y = cy - ((cy - cam.y) / cam.s) * s;
    cam.s = s;
    if (phone) ownScale = s;
    keepInSight();
    suspendFollow();
    applyCamera(false);
  }
  /**
   * 捲動，或捏合（瀏覽器送 ctrlKey）、按住 ctrl／cmd 再滾時縮放，並停止跟隨。
   * inside 是白板上的隔離框：給了的話 x、y 是那個框裡的座標。
   */
  function wheel({ dx, dy, zoom: zooming, x, y }, inside = null) {
    if (inside) {
      const r = inside.getBoundingClientRect();
      x = r.left - stageLeft() + x * cam.s;
      y = r.top + y * cam.s;
    }
    if (zooming) return zoom(Math.exp(-dy * 0.01), x, y);
    cam.x -= dx;
    cam.y -= dy;
    keepInSight();
    suspendFollow();
    applyCamera(false);
  }
  /** 打開了角落的選單：移到不蓋住底部面板的位置，開著的時候面板長高、視窗變寬變窄都會跟著重排。 */
  function clearDock(menu) {
    cornerMenu = menu;
    placeMenu();
  }
  /** 照現在的寬度重新排版、對位；bySide 是側欄開關造成的，左右移開過的會留在原地。 */
  const resize = ({ bySide = false } = {}) => fitBars({ resized: true, bySide });
  /** 量現在的可視範圍（畫面座標）：上下是控制列與底部面板之間；phone 是手機寬度。什麼都不改。 */
  const area = () => ({ left: stageLeft(), width: stage.clientWidth, top: safeTop(), bottom: safeBottom(), phone });

  return { el: viewport, followBtn, put, remove, follow, restore, resume, goTo, zoomText, wheel, clearDock, resize, area };
}
