import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import styles from './styles.module.css';

const EDGE = 12;
const GAP = 8;

/**
 * 貼著按鈕彈出的小框，後面的頁面不變暗：放得下就在按鈕上面，不然在下面。點外面或按 Esc 收起。
 * anchor 沒給或看不見時放在畫面中間；開著的時候按鈕才藏起來，就留在原位。
 * 錯誤：無。副作用：打開時把焦點移進第一個輸入框，收起時還給按鈕。
 */
export function Popover({
  anchor,
  label,
  onClose,
  children,
}: {
  anchor: HTMLElement | null;
  label: string;
  onClose(): void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return;
    let placed = false;
    const place = () => {
      const at = anchor?.getBoundingClientRect();
      // 收起來的側欄把按鈕移到畫面外面
      const seen = anchor && at && at.width > 0 && at.right > 0 && anchor.checkVisibility({ visibilityProperty: true });
      if (!seen && placed) return;
      placed = true;
      const { offsetWidth: w, offsetHeight: h } = box;
      const fit = (v: number, size: number, room: number) => Math.max(EDGE, Math.min(v, room - size - EDGE));
      const above = seen ? at.top - GAP - h : 0;
      box.style.left = `${fit(seen ? at.left : (window.innerWidth - w) / 2, w, window.innerWidth)}px`;
      box.style.top = `${fit(!seen ? (window.innerHeight - h) / 2 : above >= EDGE ? above : at.bottom + GAP, h, window.innerHeight)}px`;
    };
    place();
    const sizes = new ResizeObserver(place);
    sizes.observe(box);
    window.addEventListener('resize', place);
    box.querySelector<HTMLElement>('input')?.focus({ preventScroll: true });
    const outside = (e: PointerEvent) => {
      if (e.target instanceof Node && !box.contains(e.target) && !anchor?.contains(e.target)) close.current();
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing) return;
      e.preventDefault();
      e.stopPropagation();
      close.current();
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', escape, true);
    return () => {
      sizes.disconnect();
      window.removeEventListener('resize', place);
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', escape, true);
      const inside = box.contains(document.activeElement);
      if (inside) anchor?.focus({ preventScroll: true });
      // 點空白處收起時，瀏覽器接著會把焦點移到整頁上：等它移完再還給按鈕
      setTimeout(() => { if (!box.isConnected && document.activeElement === document.body) anchor?.focus({ preventScroll: true }); });
    };
  }, [anchor]);
  return createPortal(<div ref={ref} className={styles.popover} role="dialog" aria-label={label}>{children}</div>, document.body);
}
