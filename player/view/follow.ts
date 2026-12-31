// 跟隨：鏡頭跟著老師剛寫的地方走；學習者自己移開就停，下一回合或按「跟我來」恢復。
import { h } from '../dom.ts';
import type { Area } from './area.ts';
import type { Camera } from './camera.ts';
import type { FocusColumn } from './layout.ts';
import { columnOf, isQuestion, type Sheets } from './sheets.ts';

/** 鏡頭跟著的那一塊；marks 是裡面被標的字。keepTop：放不下時先看開頭。 */
interface Focus { el: HTMLElement; marks: Element[] | null; board: string; column: FocusColumn; keepTop: boolean }
/** 焦點：板書與圖先看開頭（keepTop），螢光筆和圈選要讓被標的字露出。 */
const focusOn = (el: HTMLElement, marks: Element[] | null = null): Focus =>
  ({ el, marks, board: el.dataset.board ?? '', column: columnOf(el), keepTop: !marks });

/** 還原到哪裡：最後一回合是第幾回合、寫上的、標記過的、最後一塊。 */
export interface Restored { turn: number | null; placed: HTMLElement[]; touched: HTMLElement[]; last: HTMLElement | null }

export interface FollowOptions {
  /** 「跟我來」按鈕的字。 */
  label: string;
  sheets: Sheets; camera: Camera; area: Area;
  /** 正在播哪一回合。 */
  playingTurn(): number;
}

export function createFollow({ label, sheets, camera, area, playingTurn }: FollowOptions) {
  const button = h('button', { class: 'wb-btn wb-follow', text: label, onclick: () => followMe() });
  let suspendedAt: number | null = null; // 學習者自己動鏡頭時的回合；下一回合或按「跟我來」恢復跟隨
  let focus: Focus | null = null; // 最後一條會讓鏡頭跟隨的指令所指的那一塊
  let framedTurn: number | null = null; // 已經照回合開頭框法對準過的回合
  let titleYielded = false; // 這回合的框法把白板標題整個捲走了

  /**
   * 「跟我來」：學習者自己移開鏡頭、而且焦點看不到任何部分時才顯示：
   * 整個離開視窗，或留在視窗內的部分整塊被底部面板、頂部控制項蓋住。
   */
  function updateButton(): void {
    let show = false;
    if (suspendedAt !== null && focus?.el.isConnected) {
      const b = camera.screenBox(focus.el, focus.marks);
      const [x0, x1] = [Math.max(0, b.left), Math.min(area.width(), b.right)];
      const [y0, y1] = [Math.max(0, b.top), Math.min(area.height(), b.bottom)];
      show = camera.pulledBack() || x1 <= x0 || y1 <= y0
        || area.covers().some((r) => r.left <= x0 && r.right >= x1 && r.top <= y0 && r.bottom >= y1);
    }
    button.classList.toggle('is-shown', show);
  }
  /**
   * 白板標題被頂部控制列蓋住時，往下移到標題整個露出、焦點仍完整在可視區內，就移過去。
   * 焦點要往下捲才看得到（放不下）時不動，標題可以捲上去。
   */
  function revealTitle({ el, marks, board }: Focus): void {
    const top = sheets.get(board)?.el.offsetTop ?? 0;
    const hidden = area.safeTop() - (camera.now.y + top * camera.now.s);
    if (hidden > 0 && camera.screenBox(el, marks).bottom + hidden <= area.safeBottom()) camera.nudge(0, hidden);
  }
  /** 鏡頭移到焦點：換白板時先對齊白板頂端；左右超出就把它的欄置中，上下超出就捲過去。 */
  function moveToFocus(animate: boolean): void {
    if (!focus?.el.isConnected) return;
    const { el, marks, board, column, keepTop } = focus;
    const { now } = camera;
    const before = `${now.x},${now.y},${now.s}`;
    if (board !== camera.board()) camera.toBoard(board, column);
    else if (now.s !== camera.followScale()) camera.realign(); // 剛寫上今日重點：三欄一起縮進來
    const box = camera.screenBox(el, marks);
    if (box.left < 0 || box.right > area.width()) camera.centerOn(board, column);
    // 題目比白板區寬時，被標的字可能還在畫面外：把它移到中間
    const marked = marks && camera.screenBox(el, marks);
    if (marked && column === 'question' && (marked.left < 0 || marked.right > area.width())) {
      camera.nudge(area.width() / 2 - (marked.left + marked.right) / 2, 0);
    }
    camera.settle();
    camera.revealY(camera.screenBox(el, marks), { keepTop });
    if (!(titleYielded && framedTurn === playingTurn())) revealTitle(focus);
    if (`${now.x},${now.y},${now.s}` !== before) camera.apply(animate);
    else updateButton();
  }
  /**
   * 回合開頭的框法：縮放回自動跟隨的大小（followScale），這一回合第一塊板書或圖的頂端
   * 放在可視區上方兩成的位置，上一回合的結尾還露出一點；不捲到白板頂端以上。之後照 revealY 跟著長高。
   * 白板標題只有整個露出或整個捲走兩種：要捲的距離不到標題那一段時不捲，捲了就不再被 revealTitle 拉回來。
   */
  function frameTurn({ el, board, column }: Focus): void {
    camera.leave();
    camera.toBoard(board, column);
    const lead = Math.round((area.safeBottom() - area.safeTop()) * 0.2);
    const titleEl = sheets.get(board)?.el.querySelector<HTMLElement>('.wb-space-title');
    const titleBlock = titleEl ? (titleEl.offsetTop + titleEl.offsetHeight + 8) * camera.now.s : 0;
    const dy = camera.screenBox(el).top - (area.safeTop() + lead);
    titleYielded = dy > titleBlock;
    if (titleYielded) camera.nudge(0, -dy);
  }
  /** 這回合還沒框過、而且焦點是板書欄或圖欄的板書、圖（不是標記）時，先照回合開頭的框法對準。 */
  function frameIfNewTurn(turn: number, on: Focus): boolean {
    if (turn === framedTurn || on.marks || on.column === 'notes') return false;
    framedTurn = turn;
    frameTurn(on);
    return true;
  }
  function followMe(): void {
    suspendedAt = null;
    // 「跟我來」也回到自動跟隨的縮放
    if (camera.now.s !== camera.followScale()) camera.leave();
    moveToFocus(true);
    updateButton();
  }

  // 面板變高（展開選項）時要避開的：這一回合寫入或標記過的每個板書與圖（含最後寫入的那個），
  // 不論鏡頭跟隨時有沒有輪到它；底部優先露出，比可視區還高時頂端可以捲到控制列後面
  let touchedTurn: number | null = null;
  const touched = new Set<HTMLElement>();
  function touch(turn: number | null, el: HTMLElement): void {
    if (turn !== touchedTurn) {
      touchedTurn = turn;
      touched.clear();
    }
    touched.add(el);
  }

  return {
    button, updateButton, moveToFocus,
    /** 學習者自己移開了：停止跟隨。 */
    suspend(): void { suspendedAt = playingTurn(); },
    isFollowing: (): boolean => suspendedAt === null,
    /** 恢復跟隨，但鏡頭先不動，等下一塊寫上去才移過去。 */
    resume(): void { suspendedAt = null; },
    /** 焦點在這塊白板的哪一欄；不在這塊就是板書。 */
    columnOn: (board: string): FocusColumn => (focus?.board === board ? focus.column : 'main'),
    /**
     * 鏡頭跟著這一塊（marks 是裡面被標的字），並記成這一回合動過的；學習者自己移開過的，到下一回合才恢復跟隨。
     * 沒給 turn 是回到先前寫好的：學習者移開的不動，也不算這一回合動過的。
     */
    follow(el: HTMLElement, { turn = null, marks = null }: { turn?: number | null; marks?: Element[] | null } = {}): void {
      if (turn === null && focus?.el === el) return;
      if (turn !== null) touch(turn, el);
      focus = focusOn(el, marks);
      if (suspendedAt !== null) {
        if (turn === null || turn <= suspendedAt) return updateButton();
        suspendedAt = null;
      }
      if (turn === null || !frameIfNewTurn(turn, focus)) return moveToFocus(true);
      camera.revealY(camera.screenBox(el, marks), { keepTop: true });
      camera.apply(true);
    },
    /**
     * 還原到最後一回合 turn 的樣子，不播動畫：先照回合開頭的框法對準，再讓最後一塊 last 露出，跟邊播邊看到的一樣。
     * placed 是這回合寫上的，touched 還包含只標記過的。會改鏡頭與焦點。
     */
    restore({ turn, placed, touched: els, last }: Restored): void {
      for (const el of els) touch(turn, el);
      if (!last || turn === null) return;
      const rows = placed.filter((el) => columnOf(el) !== 'notes');
      // 題目排在最下面，有別的內容時不拿它當這回合的開頭
      const opening = rows.find((el) => !isQuestion(el)) ?? rows[0];
      if (opening) {
        focus = focusOn(opening);
        frameIfNewTurn(turn, focus);
        camera.stayOn(focus.board);
      }
      focus = focusOn(last);
      moveToFocus(false);
      camera.apply(false);
    },
    /** 底部面板長高了：這一回合動過的不要被它蓋住。 */
    avoidDock(): void {
      if (suspendedAt !== null) return updateButton();
      const boxes = [...touched].filter((el) => el.isConnected && el.dataset.board === camera.board()).map((el) => camera.screenBox(el));
      const dy = Math.max(0, ...boxes.map((b) => b.bottom - area.safeBottom()));
      if (dy <= 0) return updateButton();
      camera.nudge(0, -dy);
      camera.apply(true);
    },
  };
}
export type Follow = ReturnType<typeof createFollow>;
