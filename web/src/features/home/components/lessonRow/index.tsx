import { Link } from '@tanstack/react-router';
import { Icon } from '@/features/home/components/icon/index.tsx';
import { useLessonChange } from '@/features/home/hooks/useLessonChange.ts';
import type { LessonRow as Row } from '@/features/home/types/index.ts';
import { useText } from '@/shared/language/index.ts';
import styles from './styles.module.css';

/** 課程紀錄的一堂課：打開、改名、刪除。onDelete 在按下刪除時叫，byKeyboard 是用鍵盤按的；onDeleted 在刪掉之後叫，這一列已經不在了。 */
export function LessonRow({
  row,
  onRename,
  onDelete,
  onDeleted,
}: {
  row: Row;
  onRename(): void;
  onDelete(byKeyboard: boolean): void;
  onDeleted(): void;
}) {
  const { home: t } = useText();
  const { id, title, about, terminalUrl } = row;
  const { busy, problem, remove } = useLessonChange(id, onDeleted);
  const note = <small className={row.unfinished ? styles.unfinished : undefined}>{busy ? t.deleting : row.note}</small>;
  return (
    <div className={`${styles.item} ${row.locked ? '' : styles.changeable}`}>
      {terminalUrl ? (
        <>
          <a href={terminalUrl}><b>{title}</b></a>
          {/* 連到說明與「從網頁接手」 */}
          <Link to="/lessons/$id" params={{ id }}>{note}</Link>
          <small>{about}</small>
        </>
      ) : <Link className={styles.whole} to="/lessons/$id" params={{ id }}><b>{title}</b>{note}<small>{about}</small></Link>}
      {!row.locked && (
        <span className={styles.actions}>
          <button type="button" aria-label={t.renameOne(title)} title={t.rename} onClick={onRename}><Icon name="pencil" /></button>
          <button
            type="button"
            aria-label={t.removeOne(title)}
            title={t.remove}
            aria-disabled={busy}
            onClick={(e) => {
              onDelete(e.detail === 0);
              remove();
            }}
          >
            <Icon name="bin" />
          </button>
        </span>
      )}
      {problem && <small role="alert" className={styles.problem}>{problem}</small>}
    </div>
  );
}
