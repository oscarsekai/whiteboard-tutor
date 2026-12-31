import { Link } from '@tanstack/react-router';
import type { LessonView, TeacherChoice } from '@shared/lesson.ts';
import { useEffect, useRef, useState, type ComponentType } from 'react';
import { Preparing } from '@/features/classroom/components/preparing/index.tsx';
import { Replay } from '@/features/classroom/components/replay/index.tsx';
import { SwitchDialog } from '@/features/classroom/components/switchDialog/index.tsx';
import { TeacherNotice } from '@/features/classroom/components/teacherNotice/index.tsx';
import { TerminalNotice } from '@/features/classroom/components/terminalNotice/index.tsx';
import { TooManyMaterials } from '@/features/classroom/components/tooManyMaterials/index.tsx';
import { UnreadableDialog } from '@/features/classroom/components/unreadableDialog/index.tsx';
import { Whiteboard, type LessonTutorEditor } from '@/features/classroom/components/whiteboard/index.tsx';
import { useCancelLesson } from '@/features/classroom/hooks/useCancelLesson.ts';
import { useChangeTeacher } from '@/features/classroom/hooks/useChangeTeacher.ts';
import { useLesson } from '@/features/classroom/hooks/useLesson.ts';
import { useLessonActions } from '@/features/classroom/hooks/useLessonActions.ts';
import { useLessonMaterials } from '@/features/classroom/hooks/useLessonMaterials.ts';
import { useLessonVisit } from '@/features/classroom/hooks/useLessonVisit.ts';
import { useUnreadable } from '@/features/classroom/hooks/useUnreadable.ts';
import { useText } from '@/shared/language/index.ts';
import styles from './styles.module.css';

/** 由路由檔接上，這一頁只決定什麼時候打開：換模型的選單、老師設定的對話框、按鈕上的模型名稱、自訂老師的表單。 */
export interface LessonPageProps {
  id: string;
  ChangeTeacher: ComponentType<{
    anchor: HTMLElement | null;
    current: LessonView['teacher'];
    changing: TeacherChoice | null;
    notChanged: string | null;
    onChange(choice: TeacherChoice): void;
    onSettings(): void;
    onClose(): void;
  }>;
  TeacherSettings: ComponentType<{ onClose(): void }>;
  TeacherName: ComponentType<{ choice: TeacherChoice }>;
  TutorEditor: LessonTutorEditor;
}

/** 這些狀態可以換老師。 */
const CHANGEABLE: LessonView['status'][] = ['not_ready', 'writing', 'ready', 'interrupted', 'done'];

export function LessonPage({ id, ChangeTeacher, TeacherSettings, TeacherName, TutorEditor }: LessonPageProps) {
  const { lesson: t, app, back, pageTitle } = useText();
  const { lesson: latest, inTerminal, opened, commands, assets, lost, queuedText, reviewHref, webCheck, problem } = useLesson(id);
  const { asking, confirming } = useUnreadable();
  const { send, sending, changeTutor, saveSeen, seenFailed, loadBlueprint } = useLessonActions(id, confirming);
  const { leaving, failed: cancelFailed, cancel } = useCancelLesson(id);
  const { changing, notChanged, dismiss, change } = useChangeTeacher(id);
  const materials = useLessonMaterials(id, confirming);
  const [open, setOpen] = useState<'teacher' | 'confirm' | 'settings' | null>(null);
  const [teacherAnchor, setTeacherAnchor] = useState<HTMLButtonElement | null>(null);
  const picks = useRef(0);
  const visit = useLessonVisit({ latest, opened, send, saveSeen });
  const { lesson, parked } = visit;
  const title = lesson?.title;
  useEffect(() => { document.title = title ? pageTitle(title) : app; }, [title, pageTitle, app]);

  const home = <Link className="btn" to="/">{back}</Link>;
  // 自己取消的課，離開前也會收到「已經刪除」
  if (problem && !leaving) return <main className={styles.note}><p role="alert">{problem}</p>{home}</main>;
  if (lesson && inTerminal) return <><header className={styles.header}>{home}</header><TerminalNotice lesson={lesson} /></>;
  if (!lesson || !opened) return <header className={styles.header}>{home}</header>;
  const { teacher } = lesson;
  const notice = { lesson, sending, onSend: send, onChangeTeacher: () => setOpen('teacher'), onSettings: () => setOpen('settings') };
  const shownModel = changing ?? teacher;
  const teacherButton = CHANGEABLE.includes(lesson.status) && (
    <button
      ref={setTeacherAnchor}
      type="button"
      className={`btn ${styles.teacher}`}
      aria-haspopup="dialog"
      aria-expanded={open === 'teacher'}
      title={t.changeModel}
      onClick={() => setOpen((now) => (now === 'teacher' ? null : 'teacher'))}
    >
      {/* 讀不到教材要先問的時候，按鈕還是原本的模型 */}
      {shownModel ? <TeacherName choice={shownModel} /> : t.pickModel}
    </button>
  );
  const tooMany = (
    <TooManyMaterials lesson={lesson} removing={materials.removing} failed={materials.removeFailed} onRemove={materials.remove} />
  );
  /** 換好了選單留著；沒換成就打開來說明，只是讀不到教材時改成詢問。正在填老師設定時都不打斷。 */
  const changeTo = async (choice: TeacherChoice, confirmed: boolean) => {
    const mine = ++picks.current;
    const failed = await change(choice, confirmed);
    // 之後又點了別的，這一次的結果就不用管了
    if (mine !== picks.current || !failed) return;
    setOpen((now) => (now === 'settings' ? now : failed.unreadable ? 'confirm' : 'teacher'));
  };
  const closeTeacher = () => {
    dismiss();
    setOpen(null);
  };
  const dialogs = (
    <>
      {asking && <UnreadableDialog materials={asking.materials} onAnswer={asking.answer} onChangeTeacher={() => setOpen('teacher')} />}
      {open === 'teacher' && (
        <ChangeTeacher
          anchor={teacherAnchor}
          current={teacher}
          changing={changing}
          notChanged={notChanged && !notChanged.unreadable ? notChanged.text : null}
          onChange={(choice) => void changeTo(choice, false)}
          onSettings={() => setOpen('settings')}
          onClose={closeTeacher}
        />
      )}
      {open === 'confirm' && notChanged?.unreadable && (
        <SwitchDialog
          materials={notChanged.unreadable}
          onAnswer={(yes) => {
            closeTeacher();
            if (yes) void changeTo(notChanged.choice, true);
          }}
        />
      )}
      {open === 'settings' && (
        <TeacherSettings onClose={() => setOpen(!notChanged ? null : notChanged.unreadable ? 'confirm' : 'teacher')} />
      )}
    </>
  );
  if (!commands.length) {
    return (
      <>
        <header className={styles.header}>
          {home}
          {teacherButton}
          {cancelFailed && <span role="alert">{t.cancelFailed}</span>}
          {lesson.status === 'preparing' && (
            <button type="button" className={`btn ${styles.cancel}`} disabled={leaving} onClick={cancel}>
              {t.cancel}
            </button>
          )}
        </header>
        <Preparing {...notice} queuedText={queuedText}>{tooMany}</Preparing>
        {dialogs}
      </>
    );
  }

  if (visit.replaying) {
    return (
      <Replay
        language={lesson.language}
        commands={commands}
        chosen={lesson.chosen}
        wrote={lesson.wrote}
        assets={assets}
        webCheck={webCheck}
        loadBlueprint={loadBlueprint}
        home={home}
        lead={
          <>
            <span className={styles.title}>{lesson.title}</span>
            <button type="button" className={`btn ${styles.onBoard}`} onClick={visit.endReplay}>
              {t.endReplay}
            </button>
          </>
        }
      />
    );
  }

  const done = lesson.status === 'done';
  // 從終端機收下的圖，老師還沒測過看圖時會先測
  const checkingImages = sending && teacher?.images === null && lesson.materials.some((m) => m.images > 0);
  const extras = (
    <>
      {done && !lesson.reopened && (
        <button type="button" className="btn" disabled={sending} onClick={() => void visit.reopen()}>
          {t.reopen}
        </button>
      )}
      {done && reviewHref && <a className="btn" href={reviewHref} download>{t.review}</a>}
      {visit.problem && <span role="alert">{t.press[visit.problem]}</span>}
      {checkingImages && <span role="status" className="gray">{t.checkingImages}</span>}
    </>
  );
  let dock = (
    <>
      {tooMany}
      <TeacherNotice {...notice} />
      {done && !lesson.closeFailed && <b>{lesson.reopened ? t.reopened : t.done}</b>}
      {extras}
    </>
  );
  if (parked) {
    dock = (
      <>
        <b>{done ? t.done : lesson.owesTurn ? t.owesTurn : t.stoppedAt(lesson.turns)}</b>
        <button type="button" className="main" disabled={sending} onClick={() => void visit.resume()}>
          {done ? t.watchRest : t.resume}
        </button>
        {extras}
        {tooMany}
        <TeacherNotice {...notice} />
      </>
    );
  }
  return (
    <>
      <Whiteboard
        lesson={lesson}
        commands={commands}
        assets={assets}
        startAt={visit.startAt}
        parked={parked}
        lost={lost}
        webCheck={webCheck}
        queuedText={queuedText}
        home={home} lead={<><span className={styles.title}>{lesson.title}</span>{seenFailed && <span role="alert">{t.seenFailed}</span>}</>}
        tools={
          <span className={styles.tools}>
            {teacherButton}
            {visit.canReplay && (
              <button type="button" className="btn" onClick={visit.replay}>
                {t.replay}
              </button>
            )}
            {!done && reviewHref && (
              <a className="btn" href={reviewHref} download>
                {t.lastReview}
              </a>
            )}
          </span>
        }
        dock={dock}
        onProgress={visit.onProgress}
        onSend={send}
        onImport={materials.add}
        onTutor={changeTutor}
        loadBlueprint={loadBlueprint}
        TutorEditor={TutorEditor}
      />
      {dialogs}
    </>
  );
}
