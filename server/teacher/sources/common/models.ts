import type { ModelOption } from '../../../../shared/lesson.ts';
import { levelsOf, PRESET_NAME } from '../../../../shared/teacher-options.ts';

/** 選單的第一項：用它自己的預設。 */
export const presetModel = (): ModelOption => ({ name: PRESET_NAME, preset: true, levels: levelsOf('', []) });
