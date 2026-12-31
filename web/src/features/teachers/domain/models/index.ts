// 模型選單的規則：一個來源可以選哪些、換模型時強度怎麼跟、哪一格不能選。只有純函式。
import type { CheckItemId, ModelOption, SourceView, TeacherChoice } from '@shared/lesson.ts';
import { ownModel, PRESET_NAME } from '@shared/teacher-options.ts';
import type { Picked } from '@/features/teachers/types/index.ts';

type Level = ModelOption['levels'][number];

/** 思考強度的名字；不認得的照原樣。 */
export const levelName = (id: string, names: Record<string, string>): string => names[id] ?? id;

export const toPicked = (o: TeacherChoice | null | undefined): Picked | null =>
  o ? { sourceId: o.sourceId, model: o.model ?? '', effort: o.effort ?? '' } : null;
export const samePicked = (a: Picked | null, b: Picked | null): boolean =>
  a !== null && b !== null && a.sourceId === b.sourceId && a.model === b.model && a.effort === b.effort;

/** 模型留空代表用它自己的預設，也就是標了 preset 的那一個。 */
export const isOption = (o: ModelOption, model: string): boolean => (model === '' ? o.preset : o.levels.some((l) => l.model === model));

/** 只知道強度是什麼、不知道還支援哪些時的一列。 */
const single = (model: string, effort: string): ModelOption => ({
  name: model || PRESET_NAME,
  preset: model === '',
  levels: [{ id: effort, model, effort }],
});

/**
 * 一個來源可以選的模型。value 是現在用的那一個。
 * agent 的清單讀不到（models 是 null）時只列預設模型和現在用的，每個只有一格，沒有拉桿可拉：沿用目前的強度，換到別家就不指定。
 * 自己填的指令與模型 API 只列設定裡那一個。清單裡沒有現在用的模型時補一列，才看得到自己在用什麼。
 */
export function optionsOf(source: SourceView, models: ModelOption[] | null, value: Picked | null): ModelOption[] {
  const current = value?.sourceId === source.id ? value : null;
  const effort = current?.effort ?? '';
  const list = source.kind !== 'agent' ? [ownModel(source)] : models ?? [single('', effort)];
  if (!current || list.some((o) => isOption(o, current.model))) return list;
  return [
    ...list,
    source.kind !== 'agent'
      ? ownModel({ name: PRESET_NAME, model: current.model, efforts: source.efforts })
      : single(current.model, effort),
  ];
}

/** 現在的強度是拉桿的第幾格。 */
export const levelAt = (o: ModelOption, p: Picked): number =>
  Math.max(
    0,
    o.levels.findIndex((l) => l.effort === p.effort && (p.model === '' || l.model === p.model)),
  );

const failedAt = (source: SourceView, model: string, effort: string): CheckItemId[] | null =>
  source.failed.find((f) => f.model === model && f.effort === effort)?.items ?? null;

/**
 * 換到這一格會不會用不了：測過沒通過的是哪幾項，沒有就是 null。
 * 預設的那一項跟模型留空是同一個模型，留空時的紀錄也算；同一格用模型名稱測過、通過了就不算。
 */
export function failedItems(source: SourceView, o: ModelOption, level: Level): CheckItemId[] | null {
  const own = failedAt(source, level.model, level.effort);
  const passed = source.passed.some((p) => p.model === level.model && p.effort === level.effort);
  return own ?? (o.preset && !passed ? failedAt(source, '', level.effort) : null);
}
/** 正在用的那一個沒通過的是哪幾項；模型留空時只看留空的紀錄。 */
export const usedFailedItems = (source: SourceView, o: ModelOption, value: Picked): CheckItemId[] | null =>
  value.model === '' ? failedAt(source, '', value.effort) : failedItems(source, o, o.levels[levelAt(o, value)]);

/** 換到這個模型時用哪一格：原本的強度，不支援就不指定（第一格）；那一格沒通過就換第一個能用的。每一格都沒通過是 null。 */
export function levelFor(source: SourceView, o: ModelOption, id: string): Level | null {
  const usable = o.levels.filter((l) => failedItems(source, o, l) === null);
  return usable.find((l) => l.id === id) ?? usable.find((l) => l.id === '') ?? usable[0] ?? null;
}
