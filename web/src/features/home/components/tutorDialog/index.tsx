import type { TutorView } from '@shared/lesson.ts';
import { Dialog } from '@/shared/components/dialog/index.tsx';
import { TutorFace } from '@/shared/components/tutorFace/index.tsx';
import { useText } from '@/shared/language/index.ts';
import styles from './styles.module.css';

interface Props {
  tutors: TutorView[];
  chosen: string;
  /** 自訂老師的清單檔讀不出來。 */
  broken: boolean;
  onChoose(id: string): void;
  /** null 是新增。 */
  onEdit(id: string | null): void;
  onClose(): void;
}

/** 選老師：內建的、自訂的，最後是新增。 */
export function TutorDialog({ tutors, chosen, broken, onChoose, onEdit, onClose }: Props) {
  const { home: t, addTutor, edit, quote } = useText();
  return (
    <Dialog title={t.pickTutor} onClose={onClose}>
      <p className="gray">{t.pickTutorHint}</p>
      {broken && <p role="alert">{t.tutorsBroken}</p>}
      {tutors.map((one) => (
        <div key={one.id} className={styles.row}>
          <button type="button" className={styles.option} aria-pressed={one.id === chosen} onClick={() => onChoose(one.id)}>
            <span className={styles.face}><TutorFace id={one.id} color={one.color} /></span>
            <span className={styles.text}><b>{one.name}</b>{t.style(one.style)}<small>{quote(one.line)}</small></span>
          </button>
          {one.mine && (
            <button type="button" className="link" aria-label={`${edit} ${one.name}`} disabled={broken} onClick={() => onEdit(one.id)}>
              {edit}
            </button>
          )}
        </div>
      ))}
      <button type="button" className={styles.add} disabled={broken} onClick={() => onEdit(null)}>{addTutor}</button>
    </Dialog>
    );
  }
