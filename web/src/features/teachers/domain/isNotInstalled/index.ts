import type { SourceView } from '@lib/shared/lesson.ts';

/** 不能用是因為這台電腦沒有安裝，不是檔案鎖之類的原因。 */
export const isNotInstalled = (source: SourceView): boolean => !source.available && Boolean(source.reason?.includes('沒有安裝'));
