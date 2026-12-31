import type { Step } from '@shared/lesson.ts';
import { useEffect, useState, type ReactNode } from 'react';
import { TeacherNotice, type TeacherNoticeProps } from '@/features/classroom/components/teacherNotice/index.tsx';
import { TutorFace } from '@/shared/components/tutorFace/index.tsx';
import { useText } from '@/shared/language/index.ts';
import { useTutors } from '@/shared/hooks/useTutors/index.ts';
import { findTutor } from '@/shared/utils/findTutor/index.ts';
import styles from './styles.module.css';

const STEPS = ['materials', 'plan', 'board'] as const satisfies Step[];

/** 從開始等到現在幾秒，每秒更新。 */
function useSeconds(since: string): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, []);
  return Math.max(0, Math.floor((now - Date.parse(since)) / 1000));
}
const Waited = ({ since }: { since: string }) => <>{useText().lesson.waited(useSeconds(since))}</>;

/** 備課畫面：還沒有任何一條白板指令之前顯示。children 放在老師的提示上面。 */
export function Preparing({ queuedText, children, ...props }: TeacherNoticeProps & { queuedText: string | null; children?: ReactNode }) {
  const { lesson: t } = useText();
  const { lesson } = props;
  const { progress } = lesson;
  const tutor = findTutor(useTutors(lesson.language).tutors, lesson.tutor);
  const failed = lesson.status === 'not_ready';
  const steps = progress?.checking ? ['check' as const, ...STEPS] : STEPS;
  const now = steps.findIndex((s) => s === progress?.step);
  const state = (i: number) => (lesson.queued || i > now ? 'later' : i === now ? 'now' : 'done');
  return (
    <main className={styles.page}>
      <span className={styles.face}><TutorFace id={tutor.id} color={tutor.color} /></span>
      <h1>{failed ? t.notReady : <>{t.preparingBy(tutor.name)}<span className="hl">{t.preparing}</span></>}</h1>
      <p className={styles.title}>{lesson.title}</p>
      {!failed && (
        <>
          {queuedText && <p>{queuedText}</p>}
          <ol className={styles.steps}>
            {steps.map((s, i) => (
              <li key={s} data-state={state(i)} aria-current={state(i) === 'now' ? 'step' : undefined}>
                {t.steps[s]}
              </li>
            ))}
          </ol>
          <p className="gray">{progress && <Waited since={progress.startedAt} />}{t.canLeave}</p>
        </>
      )}
      {children}
      <TeacherNotice {...props} />
    </main>
  );
}
