import { LESSON_MODES } from '@shared/goals.ts';
import type { TutorView } from '@shared/lesson.ts';
import { MATERIAL_TYPES } from '@shared/rules.ts';
import { Link } from '@tanstack/react-router';
import { useEffect, useRef, useState, type ComponentType, type KeyboardEvent } from 'react';
import { flushSync } from 'react-dom';
import { Icon } from '@/features/home/components/icon/index.tsx';
import { LessonRecords } from '@/features/home/components/lessonRecords/index.tsx';
import { MaterialList } from '@/features/home/components/materialList/index.tsx';
import { TutorDialog } from '@/features/home/components/tutorDialog/index.tsx';
import { LanguageSwitch } from '@/features/home/components/languageSwitch/index.tsx';
import { UndoDelete } from '@/features/home/components/undoDelete/index.tsx';
import { UrlDialog } from '@/features/home/components/urlDialog/index.tsx';
import { useHomeOverview } from '@/features/home/hooks/useHomeOverview.ts';
import { useMaterials } from '@/features/home/hooks/useMaterials.ts';
import { useRecordsPanel } from '@/features/home/hooks/useRecordsPanel.ts';
import { useStartLesson, type AfterPick } from '@/features/home/hooks/useStartLesson.ts';
import { useTutorChoice } from '@/features/home/hooks/useTutorChoice.ts';
import { TutorFace } from '@/shared/components/tutorFace/index.tsx';
import { useText } from '@/shared/language/index.ts';
import styles from './styles.module.css';

/** 由路由檔接上：老師設定的對話框、換 AI 模型的按鈕與選單、自訂老師的表單（tutorId 是 null 代表新增），還有「等模型存好再做」。 */
export interface StartPageProps {
  TeacherSettings: ComponentType<{ onClose(): void }>;
  TeacherMenu: ComponentType<{ className: string; onSettings(): void }>;
  TutorEditor: ComponentType<{
    tutorId: string | null;
    onClose(): void;
    onSaved(tutor: TutorView, added: boolean): void;
    onDeleted(): void;
  }>;
  afterPick: AfterPick;
}

/** Enter 送出、Shift+Enter 換行；輸入法選字中的 Enter 是選字（Safari 選完字才送 keydown，keyCode 是 229）。 */
const sendsForm = (e: KeyboardEvent): boolean => e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229;

const ACCEPTED = Object.keys(MATERIAL_TYPES).map((ext) => `.${ext}`).join(',');

export function StartPage({ TeacherSettings, TeacherMenu, TutorEditor, afterPick }: StartPageProps) {
  const { home: t, app, retry } = useText();
  const [settingTeacher, setSettingTeacher] = useState(false);
  /** 老師的對話框：選老師的清單，或某一位（null 是新增）的表單。 */
  const [choosing, setChoosing] = useState<'list' | { edit: string | null } | null>(null);
  /** 新的老師存好了卻沒選成。 */
  const [notPicked, setNotPicked] = useState(false);
  const [focusUndo, setFocusUndo] = useState<string | null>(null);
  const [addingUrl, setAddingUrl] = useState(false);
  const topicBox = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const voice = useTutorChoice();
  const overview = useHomeOverview();
  const records = useRecordsPanel(overview.lessons.length + overview.unreadable > 0);
  const materials = useMaterials();
  const form = useStartLesson({ tutor: voice.newLessonTutorId, sourceId: overview.sourceId, materials }, afterPick, () =>
    setSettingTeacher(true),
  );
  const { next } = overview;
  const goal = t.goals[form.mode];
  const followUp = t.followUp[form.mode];
  // 在老師設定選好之後，「沒有可以用的老師」就不成立了
  const problem = form.noTeacher && overview.hasTeacher ? null : form.problem;
  useEffect(() => { document.title = app; }, [app]);

  const write = (topic: string) => {
    form.setTopic(topic);
    topicBox.current?.focus();
  };
  const chooseTutor = (id: string) => {
    setNotPicked(false);
    setChoosing(null);
    return voice.choose(id);
  };
  const startNew = () => {
    // 窄螢幕上紀錄欄收起之後，輸入框才接得到焦點
    if (records.covering) flushSync(records.close);
    form.clear();
    materials.clear();
    topicBox.current?.focus();
  };

  return (
    <div className={`${styles.home} ${records.open ? styles.withRecords : ''}`}>
      <header className={styles.top}>
        <button
          ref={records.toggleRef}
          type="button"
          className={styles.square}
          aria-controls="lesson-records"
          aria-expanded={records.open}
          aria-label={records.open ? t.closeRecords : t.openRecords}
          onClick={records.toggle}
        >
          <Icon name="panel" />
        </button>
        <span className={styles.name}>{app}</span>
        <LanguageSwitch />
      </header>
      <LessonRecords
        id="lesson-records"
        open={records.open}
        lessons={overview.lessons}
        unreadable={overview.unreadable}
        loaded={overview.status === 'success'}
        onNew={startNew}
        onDelete={(id, byKeyboard) => setFocusUndo(byKeyboard ? id : null)}
      />
      <UndoDelete focusId={focusUndo} onUndone={() => records.toggleRef.current?.focus()} />
      {records.covering && <div className={styles.veil} onClick={records.close} />}
      <main className={styles.main} inert={records.covering}>
        <div className={styles.middle}>
          <h1>{goal.title[0]}<span className={styles.mark}>{goal.title[1]}</span>{goal.title[2]}</h1>
          <form className={styles.form} onSubmit={(e) => { e.preventDefault(); form.submit(); }}>
            <div className={styles.goals} role="radiogroup" aria-label={t.goalLabel}>
              {LESSON_MODES.map((m) => (
                <label key={m}>
                  <input type="radio" name="goal" checked={form.mode === m} onChange={() => form.setMode(m)} />
                  <span>{t.goals[m].name}</span>
                </label>
              ))}
            </div>
            <textarea
              ref={topicBox}
              className={styles.topic}
              aria-label={t.topic}
              placeholder={goal.example}
              value={form.topic}
              onChange={(e) => form.setTopic(e.target.value)}
              onKeyDown={(e) => { if (sendsForm(e)) { e.preventDefault(); form.submit(); } }} />
            {followUp && (
              <div className={styles.more} role="radiogroup" aria-label={followUp.question}>
                <span aria-hidden="true">{followUp.question}</span>
                {Object.entries(followUp.answers).map(([id, name]) => (
                  <label key={id}>
                    <input type="radio" name={form.mode} checked={form.detail === id} onChange={() => form.setDetail(id)} />
                    <span>{name}</span>
                  </label>
                ))}
              </div>
            )}
            <MaterialList list={materials.list} testing={materials.testing} disabled={form.starting} onRemove={materials.remove} />
            <div className={styles.tools}>
              <button
                type="button"
                className={styles.tool}
                aria-label={t.attachFile}
                title={t.attachFile}
                disabled={form.starting}
                onClick={() => fileInput.current?.click()}
              >
                <Icon name="clip" />
              </button>
              <button
                type="button"
                className={styles.tool}
                aria-label={t.attachUrl}
                title={t.attachUrl}
                disabled={form.starting}
                onClick={() => setAddingUrl(true)}
              >
                <Icon name="link" />
              </button>
              {voice.tutor && (
                <button
                  type="button"
                  className={styles.tool}
                  aria-label={t.changeTutor(voice.tutor.name)}
                  onClick={() => setChoosing('list')}
                >
                  <span className={styles.face}>
                    <TutorFace id={voice.tutor.id} color={voice.tutor.color} />
                  </span>
                  {voice.tutor.name}
                  <Icon name="down" />
                </button>
              )}
              <TeacherMenu className={`${styles.tool} ${styles.ai}`} onSettings={() => setSettingTeacher(true)} />
              <button type="submit" className={styles.send} aria-label={t.start} disabled={!form.canStart}><Icon name="up" /></button>
            </div>
          </form>
          {materials.over && <p role="alert" className={styles.problem}>{t.overLimit(materials.over)}</p>}
          {problem && <p role="alert" className={styles.problem}>{problem}</p>}
          {notPicked && <p role="alert" className={styles.problem}>{t.tutorNotPicked}</p>}
          {!notPicked && voice.problem && <p role="alert" className={styles.problem}>{voice.problem}</p>}
          {overview.teacherFailed && (
            <p role="alert" className={styles.problem}>
              {overview.teacherFailed === 'no_entry' ? t.noEntry : t.teachersUnread}
            </p>
          )}
          <p className={styles.how} role="status">{form.starting ? t.starting : goal.how}</p>
          {next && <p className={styles.back}>{t.next}<Link to="/lessons/$id" params={{ id: next.id }}>{t.resume(next.title)}</Link></p>}
          {overview.status === 'error' && (
            <p role="alert" className={styles.back}>
              {t.lessonsUnread}
              <button type="button" onClick={() => void overview.retry()}>
                {retry}
              </button>
            </p>
          )}
          {overview.status === 'success' && !overview.lessons.length && !overview.unreadable && (
            <section className={styles.examples}>
              <h2>{t.firstTime}</h2>
              <ul>{t.examples.map((x) => <li key={x}><button type="button" onClick={() => write(x)}>{x}</button></li>)}</ul>
            </section>
          )}
        </div>
      </main>
      <input
        ref={fileInput}
        type="file"
        hidden
        multiple
        accept={ACCEPTED}
        onChange={(e) => {
          materials.attachFiles([...(e.target.files ?? [])]);
          e.target.value = '';
        }}
      />
      {settingTeacher && <TeacherSettings onClose={() => setSettingTeacher(false)} />}
      {addingUrl && (
        <UrlDialog
          onClose={() => setAddingUrl(false)}
          onAttach={(url) => {
            materials.attachUrl(url);
            setAddingUrl(false);
          }}
        />
      )}
      {choosing === 'list' && voice.tutor && (
        <TutorDialog
          tutors={voice.tutors}
          chosen={voice.tutor.id}
          broken={voice.customBroken}
          onClose={() => setChoosing(null)}
          onChoose={(id) => void chooseTutor(id)}
          onEdit={(edit) => setChoosing({ edit })}
        />
      )}
      {choosing !== null && choosing !== 'list' && (
        <TutorEditor
          tutorId={choosing.edit} onClose={() => setChoosing('list')} onDeleted={() => setChoosing('list')}
          onSaved={(tutor, added) => {
            if (!added) return setChoosing('list');
            void chooseTutor(tutor.id).then((ok) => setNotPicked(!ok));
          }}
        />
      )}
    </div>
  );
}
