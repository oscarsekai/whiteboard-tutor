import { useEffect, useState } from 'react';
import { ModelPicker } from '@/features/teachers/components/modelPicker/index.tsx';
import { TeacherName } from '@/features/teachers/components/teacherName/index.tsx';
import { usePickTeacher } from '@/features/teachers/hooks/usePickTeacher.ts';
import { Popover } from '@/shared/components/popover/index.tsx';
import { useText } from '@/shared/language/index.ts';
import styles from './styles.module.css';

/** 首頁的按鈕：寫著新課要用哪個模型，按了在旁邊彈出選單。錯誤：沒存成時打開選單說明。副作用：改新課要用的 AI。 */
export function TeacherMenu({ className, onSettings }: { className: string; onSettings(): void }) {
  const { teachers: t } = useText();
  const [button, setButton] = useState<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const { sources, value, pick, problem, dismiss } = usePickTeacher();
  // 選單收起來之後才知道沒存成：打開來說明
  useEffect(() => { if (problem) setOpen(true); }, [problem]);
  const close = () => {
    dismiss();
    setOpen(false);
  };
  if (!sources.length) return null;
  return (
    <>
      <button
        ref={setButton}
        type="button"
        className={className}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={t.changeModel}
        onClick={() => (open ? close() : setOpen(true))}
      >
        {value ? <TeacherName choice={value} /> : <span>{t.none}</span>}
        <svg className={styles.down} viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
      </button>
      {open && (
        <Popover anchor={button} label={t.changeModel} onClose={close}>
          <ModelPicker sources={sources} value={value} onPick={pick} onSettings={() => { close(); onSettings(); }} />
          {problem && <p role="alert" className={styles.problem}>{problem}</p>}
        </Popover>
      )}
    </>
  );
}
