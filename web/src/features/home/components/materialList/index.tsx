import type { Attached } from '@/features/home/hooks/useMaterials.ts';
import { useText } from '@/shared/language/index.ts';
import styles from './styles.module.css';

export interface MaterialListProps {
  list: Attached[];
  /** 正在確認老師看不看得懂圖。 */
  testing: boolean;
  disabled: boolean;
  onRemove(material: Attached): void;
}

/** 附上的教材，按一下就移除；沒附上的另外說明原因。 */
export function MaterialList({ list, testing, disabled, onRemove }: MaterialListProps) {
  const text = useText();
  const { home: t } = text;
  const current = list.find((a) => a.state === 'checking');
  const kept = list.filter((a) => a.state !== 'failed');
  return (
    <>
      {kept.length > 0 && (
        <div className={styles.list}>
          {kept.map((a) => (
            <button
              key={a.key}
              type="button"
              className={styles.item}
              disabled={disabled || a.state === 'removing'}
              aria-label={text.materials.remove(a.name)}
              title={a.name}
              onClick={() => onRemove(a)}
            >
              <span className={styles.name}>{a.name}</span>
              {a.state === 'checking' && <small>{a !== current ? t.waitingCheck : testing ? t.checkingImages : t.checking}</small>}
              <span aria-hidden="true">×</span>
            </button>
          ))}
        </div>
      )}
      {list.map((a) => a.problem && (
        <p key={a.key} role="alert" className={styles.problem}>
          <span>{t.materialProblem(a.name, a.state === 'failed', a.problem(text))}</span>
          {a.state === 'failed' && <button type="button" aria-label={t.dismiss(a.name)} onClick={() => onRemove(a)}>×</button>}
        </p>
      ))}
    </>
  );
}
