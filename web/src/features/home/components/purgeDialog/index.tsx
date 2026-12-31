import { useLessonChange } from '@/features/home/hooks/useLessonChange.ts';
import type { DeletedRow } from '@/features/home/types/index.ts';
import { Dialog } from '@/shared/components/dialog/index.tsx';
import { useText } from '@/shared/language/index.ts';
import styles from './styles.module.css';

/** 永久刪除前再問一次。 */
export function PurgeDialog({ lesson, onDone, onClose }: { lesson: DeletedRow; onDone(): void; onClose(): void }) {
  const { home: t } = useText();
  const { busy, problem, purge } = useLessonChange(lesson.id, onDone);
  return (
    <Dialog title={t.purgeTitle} careful onClose={onClose}>
      <p className={styles.text}>{t.purgeText(lesson.title)}</p>
      <button type="button" className={`main ${styles.purge}`} disabled={busy} onClick={() => purge(lesson.deletedAt)}>
        {busy ? t.deleting : t.purge}
      </button>
      {problem && <p role="alert">{problem}</p>}
    </Dialog>
  );
}
