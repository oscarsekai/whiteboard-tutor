import { TITLE_MAX } from '@shared/title.ts';
import { useState } from 'react';
import { useLessonChange } from '@/features/home/hooks/useLessonChange.ts';
import { Dialog } from '@/shared/components/dialog/index.tsx';
import { useText } from '@/shared/language/index.ts';
import styles from './styles.module.css';

/** 改課名的對話框；空白不能存。onDone 在存好之後叫。 */
export function RenameDialog({ id, title, onDone, onClose }: { id: string; title: string; onDone(): void; onClose(): void }) {
  const { home: t } = useText();
  const [name, setName] = useState(title);
  const { busy, problem, rename } = useLessonChange(id, onDone);
  const blank = !name.trim();
  return (
    <Dialog title={t.renameTitle} onClose={onClose}>
      <form className={styles.form} onSubmit={(e) => { e.preventDefault(); if (!blank) rename(name); }}>
        <input
          aria-label={t.lessonTitle}
          autoFocus
          maxLength={TITLE_MAX}
          aria-invalid={blank}
          value={name}
          onFocus={(e) => e.target.select()}
          onChange={(e) => setName(e.target.value)}
        />
        <button type="submit" className="main" disabled={blank || busy}>{t.save}</button>
      </form>
      {blank && <p role="alert">{t.emptyTitle}</p>}
      {problem && <p role="alert">{problem}</p>}
    </Dialog>
  );
}
