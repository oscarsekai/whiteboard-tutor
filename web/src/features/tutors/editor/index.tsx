import type { TutorView } from '@shared/lesson.ts';
import { TUTOR_COLORS, TUTOR_LIMITS } from '@shared/rules.ts';
import { useState, type ComponentType, type ReactNode } from 'react';
import { useTutorForm } from '@/features/tutors/hooks/useTutorForm.ts';
import { Dialog } from '@/shared/components/dialog/index.tsx';
import { TutorFace } from '@/shared/components/tutorFace/index.tsx';
import { useText } from '@/shared/language/index.ts';
import { lookup } from '@/shared/text/index.ts';
import styles from './styles.module.css';

export interface TutorEditorProps {
  /** null 是新增一位。 */
  tutorId: string | null;
  /** 在上課頁打開時給：試講用這堂課的模型。 */
  lesson?: { id: string; sourceId: string | null };
  onClose(): void;
  /** added：是新增的那一次；選不選用由呼叫端決定。 */
  onSaved(tutor: TutorView, added: boolean): void;
  onDeleted(): void;
  /** 由路由檔接上：試講前要先檢查 AI 時，改說在檢查。sourceId 是 null 看預設的那一個。 */
  TestingNote: ComponentType<{ sourceId: string | null; children: ReactNode }>;
}

/** 自訂老師的表單，首頁與上課頁共用。關掉沒存的內容留在這個分頁。 */
export function TutorEditor({ tutorId, lesson, onClose, onSaved, onDeleted, TestingNote }: TutorEditorProps) {
  const { tutors: t, quote } = useText();
  const form = useTutorForm({ tutorId, lessonId: lesson?.id, onSaved, onDeleted });
  const { tutor, draft, sample, trying, broken } = form;
  const [deleting, setDeleting] = useState(false);
  const count = (length: number, max: number) => <small className={length > max ? styles.over : styles.count}>{length}/{max}</small>;
  let said = <p className="gray">{t.topic}</p>;
  if (trying) said = <p className="gray"><TestingNote sourceId={lesson?.sourceId ?? null}>{t.trying}</TestingNote></p>;
  else if (sample) said = <p className={styles.quote}>{quote(sample)}</p>;
  return (
    <Dialog title={tutorId === null ? t.newTitle : t.editTitle(tutor?.name ?? t.someone)} onClose={onClose}>
      <form className={styles.form} onSubmit={(e) => { e.preventDefault(); if (form.canSave) form.save(); }}>
        {broken && <p role="alert">{t.broken}</p>}
        <div className={styles.who}>
          <span className={styles.face}><TutorFace id={tutorId ?? 'new'} color={draft.color} /></span>
          <div className={styles.fields}>
            <label className={styles.label}><span>{t.name}{count(form.nameLength, TUTOR_LIMITS.name)}</span>
              <input value={draft.name} placeholder={t.nameExample} autoFocus onChange={(e) => form.setName(e.target.value)} />
            </label>
            <div className={styles.colors} role="radiogroup" aria-label={t.color}>
              {TUTOR_COLORS.map((c) => (
                <label key={c.color} title={lookup(t.colors, c.color)} style={{ background: c.color }}>
                  <input
                    type="radio"
                    name="color"
                    aria-label={lookup(t.colors, c.color)}
                    checked={draft.color === c.color}
                    onChange={() => form.setColor(c.color)}
                  />
                </label>
              ))}
            </div>
          </div>
        </div>
        <label className={styles.label}><span>{t.how}{count(form.howLength, TUTOR_LIMITS.how)}</span>
          <textarea rows={3} value={draft.how} placeholder={t.howHint} onChange={(e) => form.setHow(e.target.value)} />
        </label>
        {tutorId === null && !draft.how && (
          <p className={styles.examples}>
            <span className="gray">{t.stuck}</span>
            {t.examples.map((x) => (
              <button key={x.name} type="button" className="btn" onClick={() => form.fill(x)}>
                {x.name}
              </button>
            ))}
          </p>
        )}
        <div className={styles.trial}>
          <button type="button" className="btn" disabled={!form.canTry} onClick={form.tryOut}>
            {trying ? t.tryRestart : sample ? t.tryAgain : t.tryStart}
          </button>
          <span className="gray">{lesson ? t.costsLesson : t.costs}</span>
          <div className={styles.said} role="status">{said}</div>
          {form.trialProblem && <p role="alert" className={styles.why}>{form.trialProblem}{'\n'}{t.saveAnyway}</p>}
        </div>
        <p className="gray">{t.note}</p>
        {!deleting && (
          <div className={styles.actions}>
            <button type="submit" className="main" disabled={!form.canSave}>{tutorId === null ? t.saveNew : t.save}</button>
            {tutorId !== null && (
              <button type="button" className="link" disabled={broken} onClick={() => setDeleting(true)}>
                {t.remove}
              </button>
            )}
          </div>
        )}
        {deleting && (
          <div ref={(el) => el?.scrollIntoView({ block: 'nearest' })} className={styles.confirm}>
            <p>{t.confirm(tutor?.name ?? t.thisOne)}</p>
            <button type="button" className="btn" disabled={form.removing || broken} onClick={form.remove}>{t.removeYes}</button>
            <button type="button" className="btn" onClick={() => setDeleting(false)}>{t.removeNo}</button>
          </div>
        )}
        {form.problem && <p role="alert" className={styles.problem}>{form.problem}</p>}
      </form>
    </Dialog>
  );
}
