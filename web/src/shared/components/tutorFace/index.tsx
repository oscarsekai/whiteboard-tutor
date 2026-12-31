import { tutorFaceSvg } from '@shared/tutor-face.ts';
import styles from './styles.module.css';

/** 老師的頭像，大小跟著外層；color 是自訂老師選的顏色。錯誤：沒有這位老師時畫預設的那位。副作用：無。 */
export const TutorFace = ({ id, color }: { id: string; color?: string }) => (
  <span className={styles.face} dangerouslySetInnerHTML={{ __html: tutorFaceSvg(id, color) }} />
);
