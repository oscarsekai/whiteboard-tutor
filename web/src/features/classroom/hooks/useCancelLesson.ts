import { useMutation } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { removeLesson } from '@/features/classroom/api/index.ts';

/**
 * 取消備課中的課。
 * - loading：leaving 為 true，從按下到離開這一頁為止；這時再按不會重複送出。
 * - 錯誤：failed 為 true，課還在，可以再按一次。
 * - 空資料：不適用。
 * 副作用：課程移到最近刪除，成功後回首頁。cancel 每次 render 都是新的參考。
 */
export function useCancelLesson(id: string) {
  const navigate = useNavigate();
  const remove = useMutation({ mutationFn: () => removeLesson(id), onSuccess: () => navigate({ to: '/' }) });
  const leaving = remove.isPending || remove.isSuccess;
  return { leaving, failed: remove.isError, cancel: () => { if (!leaving) remove.mutate(); } };
}
