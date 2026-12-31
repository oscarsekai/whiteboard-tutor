import { useEffect, useRef, useState } from 'react';
import { useLessonChange } from '@/features/home/hooks/useLessonChange.ts';
import { useUndoDelete, type JustDeleted } from '@/features/home/hooks/useUndoDelete.ts';
import { useText } from '@/shared/language/index.ts';
import styles from './styles.module.css';

/**
 * 剛刪除的課，5 秒內可以按復原。焦點停在上面、正在移回、沒移成時留著，不受 5 秒限制。
 * focusId：這一堂是用鍵盤刪的，提示出現時焦點直接到「復原」，不用在 5 秒內走過整個清單。
 */
export function UndoDelete({ focusId, onUndone }: { focusId: string | null; onUndone(): void }) {
  const just = useUndoDelete();
  const [held, setHeld] = useState<JustDeleted | null>(null);
  const shown = just ?? held;
  const finish = () => {
    setHeld(null);
    onUndone();
  };
  return (
    <div role="status" className={styles.place}>
      {shown && (
        <Note
          key={shown.deletedAt}
          lesson={shown}
          focus={shown.id === focusId}
          onHold={() => setHeld(shown)}
          onRelease={() => setHeld(null)}
          onDone={finish}
        />
      )}
    </div>
  );
}

function Note({
  lesson,
  focus,
  onHold,
  onRelease,
  onDone,
}: {
  lesson: JustDeleted;
  focus: boolean;
  onHold(): void;
  onRelease(): void;
  onDone(): void;
}) {
  const { home: t, close } = useText();
  const { busy, problem, restore } = useLessonChange(lesson.id, onDone);
  const undo = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (focus) undo.current?.focus(); }, [focus]);
  return (
    <div className={styles.note}>
      <span className={styles.text}>{problem ?? t.justDeleted(lesson.title)}</span>
      <button
        ref={undo}
        type="button"
        aria-disabled={busy}
        onFocus={onHold}
        onBlur={() => {
          if (!busy && !problem) onRelease();
        }}
        onClick={() => {
          onHold();
          restore(lesson.deletedAt);
        }}
      >
        {t.undo}
      </button>
      {problem && <button type="button" onClick={onRelease}>{close}</button>}
    </div>
  );
}
