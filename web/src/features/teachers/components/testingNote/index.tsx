import type { ReactNode } from 'react';
import { useTesting } from '@/features/teachers/hooks/useTesting.ts';
import { useText } from '@/shared/language/index.ts';

/** 等 AI 時的提示：這個來源正在被檢查就說在檢查，不然顯示 children。sourceId 是 null 看預設的那一個。錯誤：當成沒有在檢查。副作用：顯示的時候定期問。 */
export function TestingNote({ sourceId, children }: { sourceId: string | null; children: ReactNode }) {
  const { teachers: t } = useText();
  return <>{useTesting(sourceId) ? t.testingNote : children}</>;
}
