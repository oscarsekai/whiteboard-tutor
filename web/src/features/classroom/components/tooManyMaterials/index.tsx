import type { LessonView } from '@shared/lesson.ts';
import { findOverLimit } from '@shared/materials.ts';
import { usingMaterials } from '@shared/status.ts';
import { useText } from '@/shared/language/index.ts';
import styles from './styles.module.css';

export interface TooManyMaterialsProps { lesson: LessonView; removing: string | null; failed: boolean; onRemove(id: string): void }

/** 教材太多：接續終端機的課時，那邊匯入的超過網頁的上限；或老師因為內容太長停下來。列出來讓學習者移除幾份，其他時候不顯示。 */
export function TooManyMaterials({ lesson, removing, failed, onRemove }: TooManyMaterialsProps) {
  const { lesson: t, materials: words } = useText();
  const { materials, status, reopened, closeFailed, error } = lesson;
  const over = findOverLimit(materials);
  if (
    !materials.length ||
    !(over || error?.code === 'too_long') ||
    usingMaterials(status) ||
    (status === 'done' && !reopened && !closeFailed)
  )
    return null;
  return (
    <div className={styles.box}>
      <span role="alert">{over ? t.tooMany(words.over(over.name, over.count, over.unit)) : t.tooLong}</span>
      <ul className={styles.list}>
        {materials.map((m) => (
          <li key={m.id}>
            <button
              type="button"
              className="btn"
              disabled={removing !== null}
              aria-label={words.remove(m.name)}
              title={m.name}
              onClick={() => onRemove(m.id)}
            >
              <span>{m.name}</span>
              {m.images ? words.size(m.images, 'images') : words.size(m.chars, 'chars')}×
            </button>
          </li>
        ))}
      </ul>
      {failed && <span role="alert">{t.notRemoved}</span>}
    </div>
  );
}
