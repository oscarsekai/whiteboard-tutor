import { withoutPlaceholders } from '@shared/board/interactive.ts';
import type { BoardCommand, Language, WebCheck } from '@shared/lesson.ts';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { createPlayer, type Player } from '@player/core.ts';
import { slot } from '@/features/classroom/components/whiteboard/mount.ts';
import type { AssetView } from '@/features/classroom/hooks/useLesson.ts';
import { useLanguage } from '@/shared/language/index.ts';

export interface ReplayProps {
  /** 課程的語言。 */
  language: Language;
  /** 要播的指令；只看打開時的，途中新寫的不播。 */
  commands: BoardCommand[];
  /** 每回合當時選了哪個選項。 */
  chosen: Record<number, number>;
  /** 老師請學習者寫的回合，當時寫了什麼。 */
  wrote: Record<number, string>;
  assets: Record<string, AssetView>;
  webCheck: WebCheck | null;
  /** 左上角的內容；底部留給講稿與選項，不多佔白板。 */
  lead: ReactNode;
  /** 側欄最上面：回首頁。 */
  home: ReactNode;
  loadBlueprint(): Promise<string | null>;
}

/** 從頭重播：跟複習包一樣只能看，不能作答，也不會記下看到哪裡。 */
export function Replay(props: ReplayProps) {
  const { assets, lead, home } = props;
  const root = useRef<HTMLDivElement>(null);
  const player = useRef<Player | null>(null);
  const [leadSlot] = useState(slot);
  const [homeSlot] = useState(slot);
  const page = useLanguage();
  const [start] = useState({ ...props, page });

  useEffect(() => {
    if (!root.current) return;
    const commands: BoardCommand[] = withoutPlaceholders(start.commands);
    const titles = new Map<string, string>();
    for (const { board, title } of commands) {
      if (typeof board !== 'string' || titles.has(board)) continue;
      titles.set(board, typeof title === 'string' ? title : board);
    }
    const p = createPlayer({
      mode: 'review',
      root: root.current,
      language: start.language,
      frameLanguage: start.page,
      lead: leadSlot,
      home: homeSlot,
      chosen: start.chosen,
      wrote: start.wrote,
      assets: start.assets,
      webCheck: start.webCheck,
      boardList: [...titles].map(([board, title]) => ({ board, title })),
      loadBlueprint: start.loadBlueprint,
      onTocJump: (board) => p.fastForwardTo(board),
      onIdle: () => p.setEnded(true),
    });
    player.current = p;
    p.enqueue(commands);
    return () => {
      player.current = null;
      p.destroy();
    };
  }, [leadSlot, homeSlot, start]);
  useEffect(() => {
    for (const [key, a] of Object.entries(assets)) player.current?.setAsset(key, a);
  }, [assets]);

  return (
    <>
      <div ref={root} />
      {createPortal(lead, leadSlot)}
      {createPortal(home, homeSlot)}
    </>
  );
}
