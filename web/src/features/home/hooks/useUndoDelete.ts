import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { deletedLessonsQueryOptions } from './homeQueries.ts';

export interface JustDeleted { id: string; title: string; deletedAt: string }

/** 刪除後多久內可以直接按復原。 */
const UNDO_MS = 5000;
const left = (deletedAt: string): number => Math.max(0, Date.parse(deletedAt) + UNDO_MS - Date.now());

/**
 * 剛剛刪除的那一堂，可以復原；過了 5 秒是 null。看的是刪除時間，所以在備課頁取消的課回到首頁也有。
 * - loading、錯誤：null；之後仍然可以從最近刪除移回。
 * - 空資料：沒有剛刪除的課時 null。
 * 副作用：無（只計時）。
 */
export function useUndoDelete(): JustDeleted | null {
  const newest = useQuery(deletedLessonsQueryOptions).data?.lessons[0];
  const deletedAt = newest?.deletedAt ?? null;
  const [expired, setExpired] = useState<string | null>(null);
  useEffect(() => {
    if (deletedAt === null) return;
    const timer = setTimeout(() => setExpired(deletedAt), left(deletedAt));
    return () => clearTimeout(timer);
  }, [deletedAt]);
  return newest && deletedAt !== null && deletedAt !== expired && left(deletedAt) > 0
    ? { id: newest.id, title: newest.title, deletedAt }
    : null;
}
