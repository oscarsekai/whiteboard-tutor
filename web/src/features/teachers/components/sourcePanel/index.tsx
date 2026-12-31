import type { SourceView } from '@shared/lesson.ts';
import { useState } from 'react';
import { CheckResult } from '@/features/teachers/components/checkResult/index.tsx';
import { SourceFields } from '@/features/teachers/components/sourceFields/index.tsx';
import { useSourceForm, type SourceForm } from '@/features/teachers/hooks/useSourceForm.ts';
import type { Change, Changed } from '@/features/teachers/hooks/useTeacherSettings.ts';
import type { SourceKind } from '@/features/teachers/types/index.ts';
import { useText } from '@/shared/language/index.ts';
import styles from './styles.module.css';

interface Props {
  kind: SourceKind;
  source: SourceView | null;
  inUse: boolean;
  busy: boolean;
  onApply(input: Change['input'], goal: Change['goal']): Promise<Changed>;
  onRemove(): void;
}

/** 選中的來源：設定、測試結果、測試與使用。改了還沒測時，之前的測試結果先收起來。 */
export function SourcePanel({ kind, source, inUse, busy, onApply, onRemove }: Props) {
  const { teachers: t } = useText();
  const form = useSourceForm(kind, source);
  const [removing, setRemoving] = useState(false);
  /** 沒通過而沒有存的那次結果；欄位再改過就不算了。 */
  const [rejected, setRejected] = useState<{ fields: SourceForm['fields']; source: SourceView } | null>(null);
  const unsaved = rejected?.fields === form.fields;
  const tested = unsaved ? rejected.source : form.edited ? null : source;
  const testing = source?.testing === true;
  const done = inUse && !form.edited && source?.check?.ok === true;
  const blocked = busy || testing || form.missing !== null || source?.available === false;
  const apply = async (goal: Change['goal']) => {
    const result = await onApply(form.input, goal);
    if (result.rejected) setRejected({ fields: form.fields, source: result.rejected });
  };
  return (
    <form className={styles.panel} onSubmit={(e) => { e.preventDefault(); if (!blocked && !done) void apply('use'); }}>
      <fieldset className={styles.fields} disabled={busy || testing}><SourceFields kind={kind} source={source} form={form} /></fieldset>
      {source?.wholeTurn && <p className="gray">{t.wholeTurn}</p>}
      {kind === 'agent' && <p className="gray">{t.ownAccount}</p>}
      {tested?.check && !testing && <CheckResult source={tested} unsaved={unsaved} />}
      {form.missing && form.edited && <p className="gray">{form.missing}</p>}
      <div className={styles.bar}>
        <button type="button" className="btn" disabled={blocked} onClick={() => void apply('test')}>
          {testing ? t.testing : tested?.check ? t.testAgain : t.test}
        </button>
        {source && kind !== 'agent' && (removing
          ? <button type="button" className={`btn ${styles.danger}`} disabled={busy} onClick={onRemove}>{t.confirmRemove}</button>
          : <button type="button" className="btn" disabled={busy} onClick={() => setRemoving(true)}>{t.remove}</button>)}
        <button type="submit" className={`main ${styles.use}`} disabled={blocked || done}>{done ? t.using : t.use}</button>
      </div>
      {testing && <p role="status" className="gray">{t.testingText}</p>}
    </form>
  );
}
