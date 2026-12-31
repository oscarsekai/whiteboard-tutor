import type { Language } from '@shared/lesson.ts';
import { useLanguageChoice } from '@/features/home/hooks/useLanguageChoice.ts';
import { useText } from '@/shared/language/index.ts';
import styles from './styles.module.css';

/** 每種語言用它自己的寫法，看不懂現在的介面也找得到。 */
const NAMES: { id: Language; name: string }[] = [{ id: 'zh-Hant', name: '中文' }, { id: 'en', name: 'English' }];

/** 首頁右上角的語言切換。 */
export function LanguageSwitch() {
  const t = useText();
  const { language, notSaved, choose } = useLanguageChoice();
  return (
    <div className={styles.place}>
      <div className={styles.switch} role="group" aria-label={t.language}>
        {NAMES.map((l) => (
          <button key={l.id} type="button" lang={l.id} aria-pressed={l.id === language} onClick={() => choose(l.id)}>
            {l.name}
          </button>
        ))}
      </div>
      {notSaved && <p role="alert" className={styles.problem}>{t.languageNotSaved}</p>}
    </div>
  );
}
