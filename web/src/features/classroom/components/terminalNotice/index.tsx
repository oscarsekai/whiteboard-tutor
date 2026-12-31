import type { LessonView } from '@shared/lesson.ts';
import { useState } from 'react';
import { useTakeover } from '@/features/classroom/hooks/useTakeover.ts';
import { Dialog } from '@/shared/components/dialog/index.tsx';
import { useText } from '@/shared/language/index.ts';
import styles from './styles.module.css';

/** 課在終端機那邊：帶去那個白板頁，或確認之後從網頁接手。 */
export function TerminalNotice({ lesson }: { lesson: LessonView }) {
  const { lesson: t } = useText();
  const [confirming, setConfirming] = useState(false);
  const { taking, problem, take } = useTakeover(lesson.id);
  const { title, terminalUrl } = lesson;
  if (!terminalUrl)
    return (
      <main className={styles.page}>
        <h1>{t.terminalPreparing}</h1>
        <p className={styles.title}>{title}</p>
        <p>{t.terminalPreparingText}</p>
      </main>
    );
  return (
    <>
      <main className={styles.page}>
        <h1>{t.terminal}</h1>
        <p className={styles.title}>{title}</p>
        <p>{t.terminalText}</p>
        <div className={styles.bar}>
          <a className="main" href={terminalUrl}>{t.openTerminal}</a>
          <button type="button" className="btn" onClick={() => setConfirming(true)}>{t.takeover}</button>
        </div>
      </main>
      {confirming && (
        <Dialog title={t.takeoverTitle} onClose={() => setConfirming(false)}>
          <p>{t.takeoverText}</p>
          {problem && !taking && <p role="alert">{problem}</p>}
          {taking && <p role="status" className="gray">{t.takingText}</p>}
          <button type="button" className="main" disabled={taking} onClick={take}>{taking ? t.taking : t.takeoverYes}</button>
        </Dialog>
      )}
    </>
  );
}
