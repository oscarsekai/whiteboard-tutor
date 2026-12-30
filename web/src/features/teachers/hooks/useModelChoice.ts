import type { TeacherChoice } from '@lib/shared/lesson.ts';
import { samePicked, toPicked } from '@/features/teachers/domain/models/index.ts';
import type { Picked } from '@/features/teachers/types/index.ts';

/**
 * 選單上打勾的那一個，和點了別的要做什麼。
 * - loading、錯誤：不會發生，內容由外面給。
 * - 空資料：choice 是 null 時 value 也是 null。
 * pick：點的跟現在的一樣就不叫 onChange。副作用：無。每次 render 都是新的參考。
 */
export function useModelChoice(choice: TeacherChoice | null, onChange: (choice: TeacherChoice) => void) {
  const value = toPicked(choice);
  return { value, pick: (next: Picked) => { if (!samePicked(next, value)) onChange(next); } };
}
