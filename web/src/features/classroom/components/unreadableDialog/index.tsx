import { Dialog } from '@/shared/components/dialog/index.tsx';
import { useText } from '@/shared/language/index.ts';
import styles from './styles.module.css';

export interface UnreadableDialogProps { materials: string[]; onAnswer(goOn: boolean): void; onChangeTeacher(): void }

/** 老師讀不到從終端機收下的一些教材：說是哪幾份，學習者決定要不要繼續。 */
export function UnreadableDialog({ materials, onAnswer, onChangeTeacher }: UnreadableDialogProps) {
  const { lesson: t } = useText();
  return (
    <Dialog title={t.unreadableTitle} onClose={() => onAnswer(false)}>
      <p>{t.unreadableText}</p>
      <ul className={styles.list}>{materials.map((m, i) => <li key={i}>{m}</li>)}</ul>
      <div className={styles.bar}>
        <button type="button" className="btn" onClick={() => { onAnswer(false); onChangeTeacher(); }}>{t.changeTeacher}</button>
        <button type="button" className="main" onClick={() => onAnswer(true)}>{t.goOn}</button>
      </div>
    </Dialog>
  );
}
