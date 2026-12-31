import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { useText } from '@/shared/language/index.ts';
import styles from './styles.module.css';

/**
 * 蓋在目前頁面上的對話框：Esc、點外面、按「關閉」都會收起，焦點回到原本的按鈕（瀏覽器的 dialog 內建）。
 * 錯誤：無。副作用：打開時把焦點移進對話框；careful 時停在「關閉」上，連按 Enter 不會直接做下去。
 */
export function Dialog({
  title,
  careful = false,
  onClose,
  children,
}: {
  title: string;
  careful?: boolean;
  onClose(): void;
  children: ReactNode;
}) {
  const t = useText();
  const ref = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  // 在欄位裡拖曳選字、放開時滑到外面，也會算成點在外面；要從外面按下去的才收起
  const pressedOutside = useRef(false);
  // 要在離開頁面之前收起，瀏覽器才會把焦點還給原本的按鈕；一般的 effect 太晚
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    if (careful) closeRef.current?.focus();
    return () => dialog?.close();
  }, [careful]);
  return (
    <dialog
      ref={ref}
      className={styles.dialog}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onPointerDown={(e) => {
        pressedOutside.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && pressedOutside.current) onClose();
      }}
    >
      <div className={styles.body}>
        <h2>{title}</h2>
        {children}
        <button ref={closeRef} type="button" className="link" onClick={onClose}>{t.close}</button>
      </div>
    </dialog>
  );
}
