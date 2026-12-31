import type { CheckItemView, SourceView } from '@shared/lesson.ts';
import { serverText } from '@/shared/domain/serverText/index.ts';
import { useLanguage, useText } from '@/shared/language/index.ts';
import { lookup } from '@/shared/text/index.ts';
import styles from './styles.module.css';

/** 測試結果，一項一行；沒過的說明原因。看圖沒過只是不能看圖，不算失敗。unsaved：這是還沒存的設定的結果。 */
export function CheckResult({ source, unsaved }: { source: SourceView; unsaved: boolean }) {
  const { teachers: t } = useText();
  const language = useLanguage();
  const { check, kind } = source;
  if (!check) return null;
  const start = check.items.find((i) => i.id === 'start');
  const why = ({ id, code, detail: said }: CheckItemView) => {
    const detail = serverText(said, language);
    return id !== 'start' && code && code === start?.code ? t.sameReason : (
      <>
        {code && <span>{lookup(kind === 'api' ? t.checkProblem.api : t.checkProblem.agent, code)}</span>}
        {detail && <pre className={styles.detail}>{detail}</pre>}
        {kind === 'command' && id === 'start' && <span>{t.commandHint}</span>}
      </>
      );
    };
  return (
    <div className={styles.result}>
      {check.ok ? (
        <p role="status">
          {t.passed(check.firstCommandSeconds)}
          {!check.images && t.noImages}
        </p>
      ) : (
        <p role="alert" className={styles.bad}>
          {t.notPassed}
          {unsaved && t.notSaved}
        </p>
      )}
      <ul>
        {check.items.map((i) => (
          <li key={i.id} data-ok={i.ok}>
            <b>{t.checks[i.id]}</b>
            {i.ok ? t.checkResult.passed : i.id === 'vision' ? t.checkResult.noVision : t.checkResult.failed}
            {!i.ok && i.id !== 'vision' && why(i)}
          </li>
        ))}
      </ul>
    </div>
  );
}
