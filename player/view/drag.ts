// 白板區的滑鼠與觸控：拖曳、點一下、滑過、滾輪。只分辨學習者做了什麼，要怎麼動由外面決定。

export interface DragOptions {
  viewport: HTMLElement;
  signal: AbortSignal;
  /** 現在的鏡頭位置，拖曳從這裡算起。 */
  from(): { x: number; y: number };
  /** 按下；回傳 true 表示只是收起東西，不開始拖曳。 */
  onPress(): boolean;
  /** 開始拖了；拖到這個位置。 */
  onStart(): void;
  onDrag(x: number, y: number): void;
  /** 點了一下、滑過；移出白板區時是 null。 */
  onTap(at: EventTarget | null): void;
  onHover(at: EventTarget | null): void;
  onWheel(e: WheelEvent): void;
}

export function listenDrag({ viewport, signal, from, onPress, onStart, onDrag, onTap, onHover, onWheel }: DragOptions): void {
  let drag: { x: number; y: number; cx: number; cy: number; moved: boolean; id: number } | null = null;
  viewport.addEventListener('pointerdown', (e) => {
    if (onPress() || e.button !== 0) return;
    const { x: cx, y: cy } = from();
    drag = { x: e.clientX, y: e.clientY, cx, cy, moved: false, id: e.pointerId };
    // 按著的時候隔離框不收滑鼠，拖曳經過才不會中斷
    viewport.classList.add('is-pressed');
  });
  window.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (!drag.moved) {
      if (Math.hypot(dx, dy) <= 5) return;
      drag.moved = true;
      viewport.classList.add('is-dragging');
      onStart();
    }
    onDrag(drag.cx + dx, drag.cy + dy);
  }, { signal });
  /** 放開白板；回傳是不是只點了一下、沒有拖。 */
  function release(e: PointerEvent): boolean {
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
    onWheel(e);
  }, { passive: false });
}
