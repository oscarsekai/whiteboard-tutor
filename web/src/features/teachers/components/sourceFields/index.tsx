import type { SourceView } from '@lib/shared/lesson.ts';
import { API_EFFORTS } from '@lib/shared/teacher-options.ts';
import { Field, ModelFields, type Labelled } from '@/features/teachers/components/field/index.tsx';
import { PROVIDERS } from '@/features/teachers/constants/providers/index.ts';
import type { SourceForm } from '@/features/teachers/hooks/useSourceForm.ts';
import type { SourceKind } from '@/features/teachers/types/index.ts';
import { useText } from '@/shared/language/index.ts';
import styles from './styles.module.css';

interface Props { kind: SourceKind; source: SourceView | null; form: SourceForm }

/** 一種來源要填的欄位。存好的 key 與參數不會回到畫面，留空就是沿用。 */
export function SourceFields({ kind, source, form: { fields, setField } }: Props) {
  const { teachers: t } = useText();
  const efforts = kind === 'api' ? API_EFFORTS[fields.provider] : source?.efforts ?? [];
  const text = (key: 'name' | 'maxChars' | 'file' | 'baseUrl' | 'key', placeholder: string, type = 'text', disabled = false) => (props: Labelled) => (
    <input {...props} type={type} disabled={disabled} value={fields[key]} placeholder={placeholder} autoComplete="off" spellCheck={false} onChange={(e) => setField(key, e.target.value)} />
  );
  return (
    <>
      {kind !== 'agent' && <Field label={t.name}>{text('name', kind === 'command' ? t.commandName : t.apiName)}</Field>}
      {kind === 'command' && (
        <>
          <Field label={t.program} hint={t.programHint}>{text('file', source?.command ? t.programSet(source.command.program) : t.programExample)}</Field>
          <Field label={t.args} hint={t.argsHint}>
            {(props) => <textarea {...props} rows={3} value={fields.args} disabled={fields.clearArgs} placeholder={source?.command?.hasArgs ? t.isSet : t.argsExample} spellCheck={false} onChange={(e) => setField('args', e.target.value)} />}
          </Field>
          {source?.command?.hasArgs && <label className={styles.check}><input type="checkbox" checked={fields.clearArgs} onChange={(e) => setField('clearArgs', e.target.checked)} />{t.clearArgs}</label>}
          <Field label={t.folders} hint={t.foldersHint}>
            {(props) => <textarea {...props} rows={2} value={fields.folders} spellCheck={false} onChange={(e) => setField('folders', e.target.value)} />}
          </Field>
        </>
      )}
      {kind === 'api' && (
        <>
          <Field label={t.which}>
            {(props) => <select {...props} value={fields.provider} onChange={(e) => { const next = PROVIDERS.find((p) => p.id === e.target.value); if (next) setField('provider', next.id); }}>{PROVIDERS.map((p) => <option key={p.id} value={p.id}>{p.name ?? t.compatible}</option>)}</select>}
          </Field>
          {fields.provider === 'compatible' && <Field label={t.url}>{text('baseUrl', t.urlExample)}</Field>}
          <Field label="API key" hint={t.keyHint}>{text('key', source?.api?.hasKey ? t.isSet : fields.provider === 'compatible' ? t.keyOptional : t.keyPaste, 'password', fields.clearKey && fields.provider === 'compatible')}</Field>
          {source?.api?.hasKey && fields.provider === 'compatible' && <label className={styles.check}><input type="checkbox" checked={fields.clearKey} onChange={(e) => setField('clearKey', e.target.checked)} />{t.clearKey}</label>}
        </>
      )}
      {kind !== 'command' && <ModelFields model={fields.model} effort={fields.effort} efforts={efforts} hint={kind === 'agent' ? t.modelDefault : t.modelName} onModel={(v) => setField('model', v)} onEffort={(v) => setField('effort', v)} />}
      {kind !== 'agent' && <Field label={t.maxChars} hint={t.maxCharsHint}>{text('maxChars', source ? t.maxCharsDefault(source.usableChars) : t.maxCharsUnknown)}</Field>}
    </>
  );
}
