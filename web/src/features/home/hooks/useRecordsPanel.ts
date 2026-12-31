import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { readRecordsOpen, writeRecordsOpen } from '@/features/home/storage/index.ts';

/** 跟 styles.module.css 的斷點一樣。 */
const NARROW = '(max-width: 860px)';
const subscribe = (onChange: () => void) => {
  const query = matchMedia(NARROW);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
};
const isNarrow = () => matchMedia(NARROW).matches;

/**
 * 課程紀錄欄的開關。寬螢幕記住上次的選擇，沒選過時有課才打開；窄螢幕每次都先收起，打開時蓋在首頁上面（covering）。
 * - loading：hasLessons 還不知道時給 false，沒選過就先收著。
 * - 錯誤：不會有；存不了選擇時只是下次不記得。
 * - 空資料：沒有課而且沒選過時是收起。
 * toggleRef 要接在開關按鈕上：close 把焦點放回那裡。
 * 副作用：窄螢幕打開時聽 Esc；toggle 在寬螢幕會記住選擇。toggle 每次 render 都是新的參考。
 */
export function useRecordsPanel(hasLessons: boolean) {
  const narrow = useSyncExternalStore(subscribe, isNarrow);
  const [saved, setSaved] = useState(readRecordsOpen);
  const [covering, setCovering] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const open = narrow ? covering : saved ?? hasLessons;
  const close = useCallback(() => {
    setCovering(false);
    toggleRef.current?.focus();
  }, []);
  useEffect(() => { if (!narrow) setCovering(false); }, [narrow]);
  useEffect(() => {
    if (!narrow || !covering) return;
    // 蓋在上面的對話框自己會收起，這時紀錄欄留著
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.isComposing && !(e.target instanceof Element && e.target.closest('dialog'))) close();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [narrow, covering, close]);
  return {
    open, covering: narrow && covering, toggleRef, close,
    toggle: () => {
      if (narrow) return setCovering(!covering);
      setSaved(!open);
      writeRecordsOpen(!open);
    },
  };
}
