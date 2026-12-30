import { Dialog } from '@/shared/components/dialog/index.tsx';
import { useText } from '@/shared/language/index.ts';
import styles from './styles.module.css';

/** 要換的模型讀不到這堂課的一些教材：說是哪幾份，學習者決定換不換。Esc 與點外面都是不換。 */
export function SwitchDialog({ materials, onAnswer }: { materials: string[]; onAnswer(change: boolean): void }) {
  const { lesson: t } = useText();
  return (
    <Dialog title={t.switchTitle} careful onClose={() => onAnswer(false)}>
      <p>{t.switchText}</p>
      <ul className={styles.list}>{materials.map((m, i) => <li key={i}>{m}</li>)}</ul>
      <div className={styles.bar}>
        <button type="button" className="btn" onClick={() => onAnswer(false)}>{t.keep}</button>
        <button type="button" className="main" onClick={() => onAnswer(true)}>{t.switchAnyway}</button>
      </div>
    </Dialog>
  );
}
