import type { SourceView } from '@shared/lesson.ts';
import { INSTALL_GUIDES } from '@/features/teachers/constants/installGuides/index.ts';
import { isNotInstalled } from '@/features/teachers/domain/isNotInstalled/index.ts';
import { serverName, serverText } from '@/shared/domain/serverText/index.ts';
import { useLanguage, useText } from '@/shared/language/index.ts';
import type { Text } from '@/shared/text/index.ts';
import styles from './styles.module.css';

const checkText = ({ check }: SourceView, t: Text['teachers']): string => {
  if (!check) return t.notTested;
  if (!check.ok) return t.testFailed;
  return check.images ? t.testedImages : t.testedNoImages;
};

/** mark：在用的那一個要標什麼；其他是 null。 */
interface Props { source: SourceView; chosen: boolean; disabled: boolean; mark: string | null; onChoose(): void }

/** 清單裡的一個來源；不能用的說明原因，沒安裝的附上安裝說明。 */
export const SourceOption = ({ source, chosen, disabled, mark, onChoose }: Props) => {
  const { teachers: t } = useText();
  const language = useLanguage();
  const name = serverName(source.name, language);
  const guide = isNotInstalled(source) ? INSTALL_GUIDES[source.id] : undefined;
  return (
    <div className={styles.row}>
      <button type="button" className={styles.option} aria-pressed={chosen} disabled={disabled} onClick={onChoose}>
        <span className={styles.text}>
          <b>{name}</b>
          <small>
            {source.available
              ? [source.model || (source.kind === 'agent' && t.ownDefault), checkText(source, t), !source.canSearch && t.cantSearch]
                  .filter(Boolean)
                  .join(t.separator)
              : serverText(source.reason ?? '', language) || t.unusable}
          </small>
        </span>
        {mark && <span className={styles.mark}>{mark}</span>}
      </button>
      {guide && <a href={guide} target="_blank" rel="noopener noreferrer" aria-label={t.installGuideFor(name)}>{t.installGuide}</a>}
      </div>
      );
    };
