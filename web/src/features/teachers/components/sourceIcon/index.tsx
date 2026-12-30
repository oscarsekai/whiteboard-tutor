import type { SourceView } from '@lib/shared/lesson.ts';
import agy from './agy.svg';
import claude from './claude.svg';
import codex from './codex.svg';
import { serverName } from '@/shared/domain/serverText/index.ts';
import { useLanguage } from '@/shared/language/index.ts';
import styles from './styles.module.css';

const ICONS: Record<string, string> = { claude, codex, agy };

/** 這個來源的圖示，只是裝飾；自己填的指令與模型 API 用名字的第一個字。錯誤：無。副作用：無。 */
export const SourceIcon = ({ source: { id, name }, size = 22 }: { source: Pick<SourceView, 'id' | 'name'>; size?: 16 | 18 | 22 }) => {
  const language = useLanguage();
  return ICONS[id]
  ? <img src={ICONS[id]} alt="" className={styles.icon} data-size={size} />
  : <b aria-hidden="true" className={`${styles.icon} ${styles.letter}`} data-size={size}>{serverName(name, language).slice(0, 1)}</b>;
};
