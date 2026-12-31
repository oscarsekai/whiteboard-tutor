import type { TeacherList } from '@shared/lesson.ts';
import { useState } from 'react';
import { SourceOption } from '@/features/teachers/components/sourceOption/index.tsx';
import { SourcePanel } from '@/features/teachers/components/sourcePanel/index.tsx';
import { useTeacherSettings, type TeacherSettingsState } from '@/features/teachers/hooks/useTeacherSettings.ts';
import type { SourceKind } from '@/features/teachers/types/index.ts';
import { Dialog } from '@/shared/components/dialog/index.tsx';
import { serverText } from '@/shared/domain/serverText/index.ts';
import { useLanguage, useText } from '@/shared/language/index.ts';
import styles from './styles.module.css';

const KINDS: SourceKind[] = ['agent', 'command', 'api'];

export interface TeacherSettingsProps { onClose(): void }

/** 老師設定的對話框：選來源、填設定、先測、設成新課要用的。哪一頁要用就由那一頁決定什麼時候打開。 */
export function TeacherSettings({ onClose }: TeacherSettingsProps) {
  const { teachers: t, retry } = useText();
  const settings = useTeacherSettings();
  return (
    <Dialog title={t.title} onClose={onClose}>
      {settings.status === 'pending' && <p className="gray">{t.loading}</p>}
      {settings.status === 'error' && (
        <p role="alert">
          {t.unread}
          <button type="button" className="link" onClick={() => void settings.retry()}>
            {retry}
          </button>
        </p>
      )}
      {settings.list && <Sources list={settings.list} settings={settings} onUsed={onClose} />}
    </Dialog>
  );
}

function Sources({ list, settings, onUsed }: { list: TeacherList; settings: TeacherSettingsState; onUsed(): void }) {
  const { teachers: t } = useText();
  const language = useLanguage();
  const inUse = list.sources.find((s) => s.id === list.defaultId);
  const [kind, setKind] = useState<SourceKind>(inUse?.kind ?? 'agent');
  /** 點過的那一個；空字串是新增。 */
  const [picked, setPicked] = useState<string | null>(null);
  // 每存一次就重新掛上表單，欄位才會是剛存好的樣子
  const [version, setVersion] = useState(0);
  const sources = list.sources.filter((s) => s.kind === kind);
  const usable = kind === 'agent' ? sources.filter((s) => s.available) : sources;
  const chosen =
    picked === '' ? null : (usable.find((s) => s.id === picked) ?? usable.find((s) => s.id === list.defaultId) ?? usable[0] ?? null);
  const pick = (id: string | null) => {
    settings.clearProblem();
    setPicked(id);
  };
  const lockReason = kind === 'command' && !list.lock.ok ? list.lock.reason : null;

  return (
    <>
      <div className={styles.tabs} role="group" aria-label={t.kindLabel}>
        {KINDS.map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={kind === k}
            onClick={() => {
              setKind(k);
              pick(null);
            }}
          >
            {t.kinds[k]}
          </button>
        ))}
      </div>
      {/* 自己填的不能用時還是點得開，才能修改或刪除 */}
      {sources.map((s) => (
        <SourceOption
          key={s.id}
          source={s}
          chosen={s === chosen}
          disabled={!s.available && s.kind === 'agent'}
          mark={s === inUse ? t.inUse : null}
          onChoose={() => pick(s.id)}
        />
      ))}
      {kind !== 'agent' && sources.length > 0 && (
        <button type="button" className={`btn ${styles.add}`} aria-pressed={chosen === null} onClick={() => pick('')}>
          {t.add}
        </button>
      )}
      {kind === 'agent' && !usable.length && <p>{t.noAgents}</p>}
      {lockReason && <p role="alert">{t.lock(serverText(lockReason, language) || t.checkProblem.agent.lock)}</p>}
      {(chosen || (kind !== 'agent' && !lockReason)) && (
        <SourcePanel
          key={`${kind}-${chosen?.id}-${version}`}
          kind={kind}
          source={chosen}
          inUse={chosen !== null && chosen === inUse}
          busy={settings.busy}
          onApply={async (input, goal) => {
            const result = await settings.apply({
              source: chosen,
              input,
              goal,
              onSaved: (id) => {
                setPicked(id);
                setVersion((v) => v + 1);
              },
            });
            if (result.used) onUsed();
            return result;
          }}
          onRemove={async () => { if (chosen && await settings.remove(chosen.id)) setPicked(null); }}
        />
      )}
      {settings.problem && <p role="alert" className={styles.problem}>{settings.problem}</p>}
    </>
  );
}
