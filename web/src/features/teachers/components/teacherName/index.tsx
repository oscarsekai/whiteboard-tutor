import type { TeacherChoice } from '@shared/lesson.ts';
import { SourceIcon } from '@/features/teachers/components/sourceIcon/index.tsx';
import { isOption, levelAt, levelName, optionsOf, toPicked } from '@/features/teachers/domain/models/index.ts';
import { useModels } from '@/features/teachers/hooks/useModels.ts';
import { useTeachers } from '@/features/teachers/hooks/useTeachers.ts';
import { serverName } from '@/shared/domain/serverText/index.ts';
import { useLanguage, useText } from '@/shared/language/index.ts';
import styles from './styles.module.css';

/** 圖示、模型名稱與思考強度，例如「Opus 中」。清單還在問時只寫是哪一家。錯誤：來源已經刪掉時照實說。副作用：無。 */
export function TeacherName({ choice }: { choice: TeacherChoice }) {
  const { teachers: t } = useText();
  const language = useLanguage();
  const { status: listed, sources } = useTeachers();
  const { modelsOf, status } = useModels(sources);
  const source = sources.find((s) => s.id === choice.sourceId);
  const p = toPicked(choice);
  if (!source || !p) return <span>{listed === 'success' ? t.deletedSource : '…'}</span>;
  const option = status(source.id) === 'loading' ? undefined : optionsOf(source, modelsOf(source.id), p).find((o) => isOption(o, p.model));
  const level = option?.levels[levelAt(option, p)]?.id;
  return (
    <span className={styles.name}>
      <SourceIcon source={source} size={18} />
      <span>
        {serverName(option?.name ?? source.name, language)}
        {level && <small>{levelName(level, t.levels)}</small>}
      </span>
    </span>
  );
}
