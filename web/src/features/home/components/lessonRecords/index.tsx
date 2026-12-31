import type { LessonSummary } from '@shared/lesson.ts';
import { useId, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { DeletedLessons } from '@/features/home/components/deletedLessons/index.tsx';
import { Icon } from '@/features/home/components/icon/index.tsx';
import { LessonRow } from '@/features/home/components/lessonRow/index.tsx';
import { RenameDialog } from '@/features/home/components/renameDialog/index.tsx';
import { useLessonSearch } from '@/features/home/hooks/useLessonSearch.ts';
import { useText } from '@/shared/language/index.ts';
import styles from './styles.module.css';

interface Props {
  id: string;
  open: boolean;
  lessons: LessonSummary[];
  unreadable: number;
  loaded: boolean;
  onNew(): void;
  /** 按下刪除時叫；byKeyboard 是用鍵盤按的。 */
  onDelete(id: string, byKeyboard: boolean): void;
}

/** 左邊的課程紀錄欄：開新課、找以前的課、依日期分組的課、改名、刪除；最下面換到最近刪除。 */
export function LessonRecords({ id, open, lessons, unreadable, loaded, onNew, onDelete }: Props) {
  const { home: t } = useText();
  const search = useLessonSearch(lessons);
  const heading = useId();
  const [showing, setShowing] = useState<'lessons' | 'deleted'>('lessons');
  const [renaming, setRenaming] = useState<{ id: string; title: string } | null>(null);
  const list = useRef<HTMLDivElement>(null);
  /** 按的那一列不見了，焦點沒有地方去時移到清單，鍵盤才能接著走。 */
  const keepFocus = () => { if (document.activeElement === document.body) list.current?.focus(); };
  const renamed = () => {
    flushSync(() => setRenaming(null)); // 對話框收起之後，才知道焦點有沒有地方去
    keepFocus();
  };
  return (
    <aside id={id} className={`${styles.records} ${open ? styles.open : ''}`} aria-label={t.records}>
      <button type="button" className={styles.wide} onClick={onNew}><Icon name="plus" />{t.newLesson}</button>
      {showing === 'lessons' && (
        <input className={styles.find} type="search" aria-label={t.find} placeholder={t.find} value={search.text}
          onChange={(e) => search.type(e.target.value, 'isComposing' in e.nativeEvent && e.nativeEvent.isComposing === true)}
          onCompositionEnd={(e) => search.type(e.currentTarget.value, false)} />
      )}
      <div ref={list} className={styles.list} tabIndex={-1}>
        {showing === 'deleted' ? <DeletedLessons onGone={keepFocus} /> : (
          <>
            {search.groups.map((g, i) => (
              <section key={g.name}>
                <h2 id={`${heading}${i}`}>{g.name}</h2>
                <ul aria-labelledby={`${heading}${i}`}>
                  {g.rows.map((row) => (
                    <li key={row.id}>
                      <LessonRow
                        row={row}
                        onRename={() => setRenaming(row)}
                        onDelete={(byKeyboard) => onDelete(row.id, byKeyboard)}
                        onDeleted={keepFocus}
                      />
                    </li>
                  ))}
                </ul>
              </section>
            ))}
            {loaded && !search.groups.length && (search.notFound || !unreadable) && (
              <p className={styles.none}>{search.notFound ? t.notFound : t.noLessons}</p>
            )}
            {unreadable > 0 && <p className={styles.none}>{t.unreadable(unreadable)}</p>}
          </>
        )}
      </div>
      <button
        type="button"
        className={`${styles.wide} ${styles.switch}`}
        onClick={() => setShowing(showing === 'deleted' ? 'lessons' : 'deleted')}
      >
        <Icon name={showing === 'deleted' ? 'back' : 'bin'} />{showing === 'deleted' ? t.backToRecords : t.deleted}
      </button>
      {renaming && <RenameDialog id={renaming.id} title={renaming.title} onDone={renamed} onClose={() => setRenaming(null)} />}
    </aside>
  );
}
