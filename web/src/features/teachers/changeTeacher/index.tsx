import type { LessonView, TeacherChoice } from '@shared/lesson.ts';
import { useEffect, useState } from 'react';
import { ModelPicker } from '@/features/teachers/components/modelPicker/index.tsx';
import { useModelChoice } from '@/features/teachers/hooks/useModelChoice.ts';
import { useTeachers } from '@/features/teachers/hooks/useTeachers.ts';
import { Popover } from '@/shared/components/popover/index.tsx';
import { useText } from '@/shared/language/index.ts';
import styles from './styles.module.css';

/** 很快換好的不顯示，免得閃一下。 */
const SLOW_MS = 800;

export interface ChangeTeacherProps {
  /** 貼著哪個按鈕彈出。 */
  anchor: HTMLElement | null;
  /** 這堂課現在用的；沒有紀錄的課是 null。 */
  current: LessonView['teacher'];
  /** 正在換成哪一個；沒在換時 null。 */
  changing: TeacherChoice | null;
  /** 上一次沒換成的說明；沒有時 null。 */
  notChanged: string | null;
  onChange(choice: TeacherChoice): void;
  onSettings(): void;
  onClose(): void;
}

function Slow() {
  const { teachers: t } = useText();
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setShown(true), SLOW_MS);
    return () => clearTimeout(timer);
  }, []);
  return shown ? <p role="status" className={styles.note}>{t.slow}</p> : null;
}

/** 換這堂課的 AI 與模型：貼著按鈕的選單，點了就換，下一次叫 AI 時生效。只影響這一堂。錯誤：沒換成的說明寫在選單裡。副作用：無，換不換由 onChange 做。 */
export function ChangeTeacher({ anchor, current, changing, notChanged, onChange, onSettings, onClose }: ChangeTeacherProps) {
  const { teachers: t, lesson, retry: retryText } = useText();
  const { status, sources, retry } = useTeachers();
  const { value, pick } = useModelChoice(changing ?? current, onChange);
  return (
    <Popover anchor={anchor} label={lesson.changeModel} onClose={onClose}>
      {status === 'pending' && <p className={styles.note}>{t.loadingModels}</p>}
      {status === 'error' && (
        <p role="alert" className={styles.note}>
          {t.unread}
          <button type="button" className="link" onClick={() => void retry()}>
            {retryText}
          </button>
        </p>
      )}
      {status === 'success' && (
        <ModelPicker sources={sources} value={value} onPick={(_source, next) => pick(next)} onSettings={onSettings} />
      )}
      {notChanged && <p role="alert" className={styles.note}>{notChanged}</p>}
      {changing && <Slow />}
    </Popover>
  );
}
