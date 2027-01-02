import type { BoardCommand, LearnerEvent, LessonView, TutorView, WebCheck } from '@shared/lesson.ts';
import { DONT_KNOW, fileExt } from '@shared/rules.ts';
import { useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { createPlayer, type Player } from '@player/core.ts';
import type { AssetView } from '@/features/classroom/hooks/useLesson.ts';
import type { Sent } from '@/features/classroom/hooks/useLessonActions.ts';
import type { Import } from '@/features/classroom/hooks/useLessonMaterials.ts';
import { useTutors } from '@/shared/hooks/useTutors/index.ts';
import { useLanguage, useText } from '@/shared/language/index.ts';
import { findTutor } from '@/shared/utils/findTutor/index.ts';
import { slot } from './mount.ts';
import styles from './styles.module.css';

const FLASH_MS = 3000;
/** 要讀完一整句的提示停久一點。 */
const LONG_FLASH_MS = 6000;
/** 不用看圖就讀得到的檔案。 */
const TEXT_FILES = ['txt', 'md'];

/** 自訂老師的表單，由路由檔接上；tutorId 是 null 代表新增，lesson 是試講要用哪一堂課的模型。 */
export type LessonTutorEditor = ComponentType<{
  tutorId: string | null;
  lesson: { id: string; sourceId: string | null };
  onClose(): void;
  onSaved(tutor: TutorView, added: boolean): void;
  onDeleted(): void;
}>;

export interface WhiteboardProps {
  lesson: LessonView;
  /** 目前收到的全部指令，只會往後加。 */
  commands: BoardCommand[];
  assets: Record<string, AssetView>;
  /** 打開時直接還原前幾條，不播動畫。 */
  startAt: number;
  /** 停著：後面的先不播，也不能作答。 */
  parked: boolean;
  lost: boolean;
  /** 查證標示；沒有紀錄的課是 null。 */
  webCheck: WebCheck | null;
  /** 排隊中要說的話；沒在排隊時 null。 */
  queuedText: string | null;
  /** 側欄按鈕右邊的課名。 */
  lead: ReactNode;
  /** 側欄最上面：回首頁。 */
  home: ReactNode;
  /** 側欄「這堂課」那一組。 */
  tools: ReactNode;
  /** 放在底部面板的內容。 */
  dock: ReactNode;
  /** 播到第幾條了。 */
  onProgress(count: number): void;
  onSend(event: LearnerEvent): Promise<Sent>;
  /** 匯入教材；回傳沒收下的原因，收下了是 null。 */
  onImport(one: Import): Promise<string | null>;
  onTutor(id: string): Promise<Sent>;
  loadBlueprint(): Promise<string | null>;
  TutorEditor: LessonTutorEditor;
}

/** 這條指令裡老師講的話：say 本身，或邊畫邊講的最後一句。 */
const spoken = (c: BoardCommand): unknown => {
  const last: unknown = c.do === 'say' ? c : Array.isArray(c.walk) ? c.walk.at(-1) : null;
  return typeof last === 'object' && last !== null && 'words' in last ? last.words : null;
};

/** 白板：掛上播放器、把新收到的指令交給它播，卸下時整個拿掉。 */
export function Whiteboard(props: WhiteboardProps) {
  const { lesson, commands, assets, startAt, parked, lost, queuedText, lead, home, tools, dock, TutorEditor } = props;
  const root = useRef<HTMLDivElement>(null);
  const player = useRef<Player | null>(null);
  const taken = useRef(0); // 已經交給播放器的條數
  const following = useRef(false); // 已經追上，之後收到的都是剛寫好的
  const [slots] = useState(() => ({ lead: slot(), home: slot(), tools: slot(), dock: slot() }));
  // 每次播完都換一個新物件：一播就完時 idle 前後都是 true，靠它讓下面的 effect 再跑一次
  const [playback, setPlayback] = useState({ idle: true });
  const { idle } = playback;
  /** 學習者剛送出、老師還沒回應的那句；checking 是還在檢查一起送的教材時要說的話。 */
  const [said, setSaid] = useState<{ text: string; checking?: string } | null>(null);
  const [notImported, setNotImported] = useState<string | null>(null);
  const { lesson: t } = useText();
  const page = useLanguage();
  /** 打開時的語言；這一頁沒有地方換語言。 */
  const [languages] = useState({ language: lesson.language, frameLanguage: page });
  const { tutors, broken } = useTutors(lesson.language);
  /** 開著的自訂老師表單；null 代表新增那一位。 */
  const [editing, setEditing] = useState<{ id: string | null } | null>(null);
  const latest = useRef({ ...props, tutors, t });
  useEffect(() => { latest.current = { ...props, tutors, t }; });

  useEffect(() => {
    if (!root.current) return;
    /** 送出：先把這一回合補完、收起選項，沒送成就放回來。 */
    const send = async (text: string, event: LearnerEvent, undo?: () => void) => {
      p.stopAsking();
      p.flush();
      setSaid({ text });
      setNotImported(null);
      const result = await latest.current.onSend(event);
      if (result === 'ok') return;
      setSaid(null);
      undo?.();
      p.flashStatus(latest.current.t.send[result], FLASH_MS);
    };
    const importMaterial = async (one: Import) => {
      const { source, text } = one;
      const name = typeof source === 'string' ? source : source.name;
      const unsure = typeof source !== 'string' && !TEXT_FILES.includes(fileExt(name)) && latest.current.lesson.teacher?.images === null;
      const mine = {
        text: [name, text].filter(Boolean).join(' '),
        checking: unsure ? latest.current.t.checkingPicture : latest.current.t.checkingMaterial,
      };
      p.stopAsking();
      p.flush();
      setSaid(mine);
      setNotImported(null);
      const why = await latest.current.onImport(one);
      // 等的時候可能又說了別的，或老師已經回應
      setSaid((now) => (now !== mine ? now : why === null ? { text: mine.text } : null));
      if (why === null) return;
      if (text) p.restoreInput(text);
      setNotImported(latest.current.t.notImported(name, why));
    };
    /** 正在換成哪一位。 */
    let picking: string | null = null;
    const p = createPlayer({
      mode: 'live', root: root.current, ...languages, lead: slots.lead, home: slots.home, tools: slots.tools, dockSlot: slots.dock,
      tutors: latest.current.tutors,
      onEditTutor: (id) => setEditing({ id }),
      loadBlueprint: () => latest.current.loadBlueprint(),
      onProgress: (count) => latest.current.onProgress(count),
      onIdle: () => setPlayback({ idle: true }),
      onChoice: (c, optionIndex) =>
        void send(Array.isArray(c.options) ? String(c.options[optionIndex]) : '', { kind: 'answer', turn: c.turn, optionIndex }),
      onQuick: (text) =>
        void send(
          text,
          text === DONT_KNOW[languages.language]
            ? { kind: 'answer', turn: latest.current.lesson.turns, dontKnow: true }
            : { kind: 'ask', type: 'quick', text },
        ),
      onChat: (text, answer) => void send(text, { kind: 'ask', type: 'chat', text, ...answer }, () => p.restoreInput(text)),
      onItem: (target, text) => void send(text, { kind: 'ask', type: 'item', text, target }),
      onAsk: (question, { inputText, reattach }) =>
        void send(
          languages.language === 'en' ? `${question.text} (${question.state})` : `${question.text}（${question.state}）`,
          { kind: 'ask', type: 'interactive', ...question },
          () => {
            p.restoreInput(inputText);
            reattach();
          }),
      onMaterialFile: (file, text, answer) => void importMaterial({ source: file, text, ...answer }),
      onMaterialUrl: (url, text, answer) => void importMaterial({ source: url, text, ...answer }),
      onEnd: () => void send('', { kind: 'end' }),
      onTutor(id) {
        const { tutors: all, lesson: now } = latest.current;
        // 這堂課記的老師讀不到（清單壞掉、刪掉了）時，畫面上的文老師只是代替的，點他要真的換過去
        const standIn = !all.some((t) => t.id === now.tutor);
        if (id === picking || (id === p.tutor() && !standIn)) return;
        const pending = picking; // 前一次還沒存好
        picking = id;
        p.setTutor(id);
        void latest.current.onTutor(id).then((sent) => {
          if (picking === id) picking = null;
          // 沒收到「存好了」也可能已經存了：照推送來的，不是照點之前的。存好的不用再設，推送會更新
          if (sent !== 'ok') p.setTutor(pending ?? latest.current.lesson.tutor);
          p.flashStatus(
            sent === 'ok' ? latest.current.t.nextTutor(findTutor(latest.current.tutors, id).name) : latest.current.t.send[sent],
            FLASH_MS,
          );
        });
      },
    });
    player.current = p;
    const { commands: all, startAt: from } = latest.current;
    const seen = all.slice(0, from);
    p.restore(seen);
    const turn = seen.at(-1)?.turn;
    p.setTranscript(String(seen.filter((c) => c.turn === turn).map(spoken).findLast(Boolean) ?? ''));
    taken.current = from;
    following.current = false;
    return () => {
      player.current = null;
      p.destroy();
    };
  }, [slots, languages]);

  // 新的指令照順序交給播放器
  useEffect(() => {
    const p = player.current;
    if (!p || parked) return;
    const fresh = commands.slice(taken.current);
    const newTurn = fresh.length > 0 && fresh[0].turn > (commands[taken.current - 1]?.turn ?? 0);
    // 老師回應下一回合了，前一回合還沒播完的直接補完
    if (newTurn && following.current && p.isBusy()) p.flush();
    following.current = true;
    if (!fresh.length) return;
    if (newTurn) setSaid(null);
    taken.current = commands.length;
    setPlayback({ idle: false });
    p.enqueue(fresh);
  }, [commands, parked, startAt]);

  const { status } = lesson;
  const last = commands.at(-1);
  const turnWritten = last?.do === 'ask' || last?.closing === true;
  useEffect(() => { if (status === 'interrupted' || status === 'done') setSaid(null); }, [status]);

  // 播完之後才決定選項開不開放：狀態可能比最後一條指令晚到
  const canAnswer = said === null && !lesson.answered && !lesson.pendingQuestions && status === 'ready';
  useEffect(() => {
    const p = player.current;
    if (!p || parked || p.isBusy()) return;
    const offer = commands.at(-1);
    if (canAnswer && offer?.do === 'ask') {
      if (p.choicesShown() !== offer) p.showChoices(offer);
    } else if (p.choicesShown()) p.hideChoices();
  }, [commands, parked, canAnswer, playback]);

  const answering = status === 'writing' && (lesson.pendingQuestions > 0 || (turnWritten && lesson.answered)); // 收到問題了，老師還沒開始回答
  const sent = said !== null && (status === 'ready' || status === 'writing');
  const wrappingUp = status === 'closing' && !last?.closing;
  const waiting = !parked && (queuedText !== null || wrappingUp || sent || answering);
  const more = !parked && !waiting && idle && (status === 'writing' || status === 'closing');
  const checking = lesson.progress?.step === 'check'; // 排隊時不會用到：那時只說在排隊
  let text = '';
  if (waiting) text = said?.checking ?? queuedText ?? (checking ? t.checkingTeacher : status === 'closing' ? t.wrappingUp : t.thinking);
  else if (more) text = checking ? t.checkingTeacher : t.writing;
  useEffect(() => {
    player.current?.setStatus(text, { waiting, busy: waiting || more, said: said?.text ?? '' });
  }, [text, waiting, more, said]);

  const ended = status === 'closing' || (status === 'done' && !lesson.reopened);
  useEffect(() => { player.current?.setEnded(ended); }, [ended]);
  useEffect(() => {
    player.current?.setTutors(tutors, broken ? t.tutorsBroken : '');
    player.current?.setTutor(lesson.tutor);
  }, [lesson.tutor, tutors, broken, t]);
  const { webCheck } = props;
  useEffect(() => { player.current?.setWebCheck(webCheck); }, [webCheck]);
  useEffect(() => { player.current?.setConnLost(lost); }, [lost]);
  useEffect(() => {
    for (const [key, a] of Object.entries(assets)) player.current?.setAsset(key, a);
  }, [assets]);

  /** 新增的那一位直接換上；修改不換人。 */
  const saved = async (id: string, name: string, added: boolean) => {
    setEditing(null);
    if (!added) return player.current?.flashStatus(t.saved, FLASH_MS);
    const sent = await latest.current.onTutor(id);
    if (sent === 'ok') player.current?.setTutor(id);
    player.current?.flashStatus(sent === 'ok' ? t.nextTutor(name) : t.savedNotChanged, LONG_FLASH_MS);
  };

  return (
    <div className={parked ? styles.parked : undefined}>
      <div ref={root} />
      {editing && (
        <TutorEditor
          tutorId={editing.id} lesson={{ id: lesson.id, sourceId: lesson.teacher?.sourceId ?? null }}
          onClose={() => setEditing(null)}
          onDeleted={() => setEditing(null)}
          onSaved={(tutor, added) => void saved(tutor.id, tutor.name, added)}
        />
      )}
      {createPortal(lead, slots.lead)}
      {createPortal(home, slots.home)}
      {createPortal(tools, slots.tools)}
      {createPortal(<>{notImported && <span role="alert" className={styles.notImported}>{notImported}</span>}{dock}</>, slots.dock)}
    </div>
  );
}
