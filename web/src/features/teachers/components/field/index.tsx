import { useId, type ReactNode } from 'react';
import { useText } from '@/shared/language/index.ts';
import styles from './styles.module.css';

export interface Labelled { id: string; 'aria-describedby'?: string }

/** 標籤、欄位、說明；children 收到要放在欄位上的屬性。 */
export function Field({ label, hint, children }: { label: string; hint?: string; children(props: Labelled): ReactNode }) {
  const id = useId();
  return (
    <div className={styles.field}>
      <label htmlFor={id}>{label}</label>
      {children({ id, ...(hint ? { 'aria-describedby': `${id}-hint` } : {}) })}
      {hint && <small id={`${id}-hint`}>{hint}</small>}
    </div>
  );
}

/** 模型與思考強度；efforts 是空的就沒有思考強度可以選。 */
export function ModelFields({
  model,
  effort,
  efforts,
  hint,
  onModel,
  onEffort,
}: {
  model: string;
  effort: string;
  efforts: string[];
  hint: string;
  onModel(v: string): void;
  onEffort(v: string): void;
}) {
  const { teachers: t } = useText();
  return (
    <>
      <Field label={t.model}>
        {(props) => (
          <input
            {...props}
            value={model}
            placeholder={hint}
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => onModel(e.target.value)}
          />
        )}
      </Field>
      {efforts.length > 0 && (
        <Field label={t.effort}>
          {(props) => (
            <select {...props} value={effort} onChange={(e) => onEffort(e.target.value)}>
              <option value="">{t.noEffort}</option>
              {efforts.map((e) => (
                <option key={e} value={e}>
                  {e}
                </option>
              ))}
            </select>
          )}
        </Field>
      )}
    </>
  );
}
