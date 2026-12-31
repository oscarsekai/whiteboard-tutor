import { useState } from 'react';
import { flushSync } from 'react-dom';
import { PurgeDialog } from '@/features/home/components/purgeDialog/index.tsx';
import { useDeletedLessons } from '@/features/home/hooks/useDeletedLessons.ts';
import { useLessonChange } from '@/features/home/hooks/useLessonChange.ts';
import type { DeletedRow } from '@/features/home/types/index.ts';
import { useText } from '@/shared/language/index.ts';
import styles from './styles.module.css';

/** 最近刪除的課：移回，或確認後永久刪除。onGone 在一列移回或刪掉之後叫，那一列已經不在了。 */
export function DeletedLessons({ onGone }: { onGone(): void }) {
  const { home: t, retry: retryText } = useText();
  const { status, retry, rows, unreadable } = useDeletedLessons();
  const [purging, setPurging] = useState<DeletedRow | null>(null);
  const finish = () => {
    flushSync(() => setPurging(null)); // 對話框收起之後，才知道焦點有沒有地方去
    onGone();
  };
  return (
    <section>
      <h2 id="deleted-lessons">{t.deleted}</h2>
      <ul aria-labelledby="deleted-lessons">
        {rows.map((row) => (
          <li key={row.deletedAt}>
            <Row row={row} onPurge={() => setPurging(row)} onRestored={onGone} />
          </li>
        ))}
      </ul>
      {status === 'success' && !rows.length && !unreadable && <p className={styles.none}>{t.noDeleted}</p>}
      {unreadable > 0 && <p className={styles.none}>{t.unreadable(unreadable)}</p>}
      {status === 'error' && (
        <p role="alert" className={styles.none}>
          {t.deletedUnread}
          <button type="button" className="link" onClick={() => void retry()}>
            {retryText}
          </button>
        </p>
      )}
      {purging && <PurgeDialog lesson={purging} onDone={finish} onClose={() => setPurging(null)} />}
    </section>
  );
}

function Row({ row, onPurge, onRestored }: { row: DeletedRow; onPurge(): void; onRestored(): void }) {
  const { home: t } = useText();
  const { busy, problem, restore } = useLessonChange(row.id, onRestored);
  return (
    <div className={styles.item}>
      <b>{row.title}</b>
      <small>{row.note}</small>
      <button type="button" aria-label={t.restoreOne(row.title)} aria-disabled={busy} onClick={() => restore(row.deletedAt)}>
        {t.restore}
      </button>
      <button
        type="button"
        aria-label={t.purgeOne(row.title)}
        aria-disabled={busy}
        onClick={() => {
          if (!busy) onPurge();
        }}
      >
        {t.purge}
      </button>
      {problem && <small role="alert" className={styles.problem}>{problem}</small>}
    </div>
  );
}
