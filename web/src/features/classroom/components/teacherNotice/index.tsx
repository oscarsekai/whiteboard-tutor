import type { LearnerEvent, LessonView } from '@shared/lesson.ts';
import { useState } from 'react';
import type { Sent } from '@/features/classroom/hooks/useLessonActions.ts';
import { serverText } from '@/shared/domain/serverText/index.ts';
import { useLanguage, useText } from '@/shared/language/index.ts';
import { lookup } from '@/shared/text/index.ts';
import styles from './styles.module.css';

/** 問題出在來源本身的原因：直接給老師設定。crashed 是認不出來的。 */
const TEACHER_FAULTS = [
  'login',
  'quota',
  'model',
  'network',
  'start',
  'lock',
  'check_failed',
  'too_long',
  'tool',
  'crashed',
  'teacher_unavailable',
];
/** 原因已經說清楚的，不再附程式的錯誤訊息。 */
const SELF_EXPLAINED = ['login', 'quota', 'model', 'network', 'quiet', 'slow', 'restarted', 'stopped'];

/** 細節是教材檔名或老師寫的字，不是 server 的說明：照原樣顯示，不換成介面的語言。 */
const AS_WRITTEN = ['unreadable', 'no_content'];

export interface TeacherNoticeProps {
  lesson: LessonView; sending: boolean; onSend(event: LearnerEvent): Promise<Sent>;
  /** 打開「換這堂課的老師」、打開老師設定。 */
  onChangeTeacher(): void; onSettings(): void;
}

/** 老師停下來、太久沒動靜，或這堂課的來源不能用時：說明狀況與下一步。其他時候不顯示。 */
export function TeacherNotice({ lesson, ...actions }: TeacherNoticeProps) {
  const { lesson: t } = useText();
  const language = useLanguage();
  const { status, closeFailed, error, teacher, teacherProblem, reopened } = lesson;
  const unclosed = status === 'done' && closeFailed;
  const stopped = status === 'not_ready' || status === 'interrupted' || unclosed;
  const unusable = teacherProblem !== null && (stopped || status === 'ready' || (status === 'done' && reopened));
  if (!stopped && !unusable && !lesson.progress?.stalled) return null;
  const code = error?.code ?? '';
  let text = t.stalled;
  if (unusable) text = t.unusable(t.trouble[teacherProblem]);
  else if (status === 'not_ready' && !error) text = t.notStarted; // 終端機開了頭、沒有上的課
  else if (stopped) text = lookup(teacher?.kind === 'api' ? t.stopped.api : t.stopped.agent, code) ?? t.stoppedDefault;
  if (unclosed && code !== 'review_failed') text = t.noSummary(text);
  const kind = unusable ? 'unusable' : stopped ? 'stopped' : 'stalled';
  const said = error?.detail ?? '';
  // 教案的問題跟課程的語言：中文課的照原樣；英文課的本來就是英文，只拿掉引用到老師誤寫的中文標題那幾行
  const asWritten = AS_WRITTEN.includes(code) || (code === 'bad_plan' && lesson.language !== 'en');
  const detail = asWritten ? said : serverText(said, language);
  // 狀況變了就換一個新的，上一次「沒有送成」才不會留著
  return (
    <Notice
      key={`${kind}-${code}`}
      kind={kind}
      text={text}
      detail={!unusable && stopped && !SELF_EXPLAINED.includes(code) ? detail : ''}
      canRetry={stopped || kind === 'stalled'}
      fault={unusable || (stopped && TEACHER_FAULTS.includes(code))}
      {...actions}
    />
  );
}

interface NoticeProps extends Omit<TeacherNoticeProps, 'lesson'> {
  kind: 'unusable' | 'stopped' | 'stalled';
  text: string;
  detail: string;
  canRetry: boolean;
  fault: boolean;
}

/** fault：問題出在來源本身，重試多半還是一樣，所以直接給老師設定。 */
function Notice({ kind, text, detail, canRetry, fault, sending, onSend, onChangeTeacher, onSettings }: NoticeProps) {
  const { lesson: t, retry } = useText();
  const [sent, setSent] = useState<Sent>('ok');
  const act = async (event: 'retry' | 'wait') => setSent(await onSend({ kind: event }));
  return (
    <>
      <span className={styles.text} role={kind === 'stalled' ? 'status' : 'alert'}>{text}</span>
      {detail && <pre className={styles.detail}>{detail}</pre>}
      {kind === 'stalled' && (
        <button type="button" className="btn" disabled={sending} onClick={() => void act('wait')}>
          {t.keepWaiting}
        </button>
      )}
      {canRetry && (
        <button type="button" className={kind === 'unusable' ? 'btn' : 'main'} disabled={sending} onClick={() => void act('retry')}>
          {retry}
        </button>
      )}
      {kind !== 'stalled' && (
        <button type="button" className={kind === 'unusable' ? 'main' : 'btn'} onClick={onChangeTeacher}>
          {t.changeTeacher}
        </button>
      )}
      {fault && <button type="button" className="btn" onClick={onSettings}>{t.settings}</button>}
      {sent !== 'ok' && sent !== 'unconfirmed' && <span role="alert">{t.press[sent]}</span>}
    </>
  );
}
