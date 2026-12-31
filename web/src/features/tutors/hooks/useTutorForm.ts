import type { Language, TutorInput, TutorView } from '@shared/lesson.ts';
import { TUTOR_COLORS, TUTOR_LIMITS, textLength, textWidth } from '@shared/rules.ts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { ApiError, errorCode } from '@/api/client.ts';
import { createTrial, createTutor, removeTutor, updateTutor } from '@/features/tutors/api/index.ts';
import { clearDraft, readDraft, writeDraft } from '@/features/tutors/storage/index.ts';
import type { TutorDraft } from '@/features/tutors/types/index.ts';
import { serverText } from '@/shared/domain/serverText/index.ts';
import { useLanguage, useText } from '@/shared/language/index.ts';
import { lookup, type Text } from '@/shared/text/index.ts';
import { preferencesQueryOptions } from '@/shared/hooks/useTutors/index.ts';

/** 每次原因不一樣的：固定文字後面接 server 說的這一次的原因。 */
const TRIAL_REASON_CODES = ['no_teacher', 'check_failed', 'failed'];

/** 試講沒成功的說明，一行一件事。 */
function explainTrial(e: Error, t: Text['tutors'], language: Language): string {
  const code = errorCode(e) ?? '';
  const reason = e instanceof ApiError && TRIAL_REASON_CODES.includes(code) ? serverText(e.reason, language) : '';
  return [lookup(t.trialProblem, code) ?? t.trialDefault, reason].filter(Boolean).join('\n');
}

interface TutorFormOptions {
  /** null 是新增。 */
  tutorId: string | null;
  /** 在上課頁打開時給，試講用這堂課的模型。 */
  lessonId?: string;
  /** added：是新增的那一次。 */
  onSaved(tutor: TutorView, added: boolean): void;
  onDeleted(): void;
}

/**
 * 一張自訂老師表單：欄位、試講、存、刪。
 * - loading：trying 是正在試講，saving、removing 是正在存、刪。
 * - 錯誤：trialProblem、problem 是給學習者看的原因，打的字都留著。
 * - 空資料：新增時名字與講法空白、顏色是第一個。
 * tutor：打開時的那一位，新增是 null。sample：現在講法的示範句，沒有是空字串。
 * 改過還沒存的內容留在這個分頁，下次打開同一張還在；存好或刪掉後清掉。
 * 副作用：試講真的叫一次 AI，改講法或卸下表單就取消；save、remove 寫進自訂老師清單。函式每次 render 都是新的參考。
 */
export function useTutorForm({ tutorId, lessonId, onSaved, onDeleted }: TutorFormOptions) {
  const { tutors: t } = useText();
  const language = useLanguage();
  const queryClient = useQueryClient();
  const { data } = useQuery(preferencesQueryOptions);
  const refresh = () => queryClient.invalidateQueries({ queryKey: preferencesQueryOptions.queryKey });
  // 打開時看到的樣子：別的分頁刪掉他時，這張表單不能自己變成新增
  const [tutor] = useState(() => data?.tutors.find((t) => t.id === tutorId) ?? null);
  const key = tutorId ?? 'new';
  const [draft, setDraft] = useState<TutorDraft>(
    () =>
      readDraft(key) ?? {
        name: tutor?.name ?? '',
        how: tutor?.how ?? '',
        color: tutor?.color ?? TUTOR_COLORS[0].color,
        formId: crypto.randomUUID(),
        sample: '',
      },
  );
  const update = (change: (before: TutorDraft) => Partial<TutorDraft>) =>
    setDraft((before) => {
      const next = { ...before, ...change(before) };
      writeDraft(key, next);
      return next;
    });

  const trying = useRef<AbortController | null>(null);
  const trial = useMutation({
    mutationFn: ({ signal, ...input }: { how: string; name?: string; lessonId?: string; language: Language; signal: AbortSignal }) =>
      createTrial(input, signal),
  });
  const stopTrial = () => {
    trying.current?.abort();
    trial.reset();
  };
  useEffect(() => () => trying.current?.abort(), []);

  const save = useMutation({
    mutationFn: ({ formId, ...input }: TutorInput & { formId: string }) =>
      tutorId === null ? createTutor({ ...input, formId }) : updateTutor(tutorId, input),
    async onSuccess(saved) {
      clearDraft(key);
      await refresh();
      onSaved(saved, tutorId === null);
    },
    async onError(e) {
      const code = errorCode(e);
      // 換新的編號，打的字留著
      if (code === 'tutor_deleted') update(() => ({ formId: crypto.randomUUID() }));
      if (code === 'not_found' || code === 'tutors_broken' || code === 'tutor_deleted') await refresh();
    },
  });
  const removal = useMutation({
    mutationFn: (id: string) => removeTutor(id),
    async onSuccess() {
      clearDraft(key);
      await refresh();
      onDeleted();
    },
    onError: () => refresh(),
  });

  const name = draft.name.trim();
  const how = draft.how.trim();
  // 存好的示範句：自訂老師沒有示範句時 line 就是講法本身
  const kept = tutor && tutor.how === how && tutor.line !== tutor.how ? tutor.line : '';
  const saveCode = errorCode(save.error);
  const nameLength = textWidth(draft.name);
  const howLength = textLength(draft.how);
  const fits = nameLength <= TUTOR_LIMITS.name && howLength <= TUTOR_LIMITS.how;
  const broken = data?.customBroken ?? false;
  return {
    tutor, draft, sample: draft.sample || kept, nameLength, howLength, broken,
    canSave: name !== '' && how !== '' && fits && !broken && !save.isPending && !removal.isPending,
    /** 正在講也能再按：停掉前一次重來。 */
    canTry: how !== '' && fits,
    setName: (value: string) => { save.reset(); update(() => ({ name: value })); },
    setColor: (value: string) => update(() => ({ color: value })),
    setHow(value: string) {
      // 講法改了，示範句和正在試講的那一次都不算數
      if (value.trim() !== how) stopTrial();
      update((before) => ({ how: value, sample: value.trim() === before.how.trim() ? before.sample : '' }));
    },
    fill: (example: { name: string; how: string }) => { stopTrial(); update(() => ({ ...example, sample: '' })); },
    trying: trial.isPending,
    trialProblem: trial.error && explainTrial(trial.error, t, language),
    tryOut() {
      trying.current?.abort();
      const controller = new AbortController();
      trying.current = controller;
      trial.mutate({ how, ...(name ? { name } : {}), ...(lessonId ? { lessonId } : {}), language, signal: controller.signal }, {
        onSuccess: ({ text }) => { if (!controller.signal.aborted) update(() => ({ sample: text })); },
      });
    },
    saving: save.isPending,
    removing: removal.isPending,
    problem: removal.error ? lookup(t.removeProblem, errorCode(removal.error)) ?? t.removeDefault
      : save.error ? (saveCode === 'tutor_deleted' ? t.deletedForm : lookup(t.saveProblem, saveCode) ?? t.saveDefault) : null,
    save() {
      stopTrial();
      removal.reset();
      // 沒帶 sample 而講法沒變時，server 會保留原本的
      save.mutate({ formId: draft.formId, name, how, color: draft.color, ...(draft.sample ? { sample: draft.sample } : {}) });
    },
    remove() {
      if (tutorId === null || removal.isPending) return;
      stopTrial();
      save.reset();
      removal.mutate(tutorId);
    },
  };
}
