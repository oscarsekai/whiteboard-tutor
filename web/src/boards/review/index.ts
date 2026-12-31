// 複習包：讀內嵌在檔案裡的指令，從第一回合開始播。不連任何 server。
import '@player/player.css';
import '../page.css';
import { createPlayer, type PlayerConfig } from '@player/core.ts';
import type { BoardCommand } from '@shared/lesson.ts';
import { lessonLanguage } from '@shared/rules.ts';

/** server/review/review.ts 放進頁面的資料。 */
interface ReviewData extends Pick<PlayerConfig, 'chosen' | 'wrote' | 'assets' | 'webCheck'> {
  head: { language: string };
  blueprint: string | null;
  commands: BoardCommand[];
}

// 要在程式剛開始執行時讀，之後就拿不到了
const nonce = document.currentScript?.nonce;
const data: ReviewData = JSON.parse(document.getElementById('wb-data')?.textContent ?? '');
const titles = new Map<string, string>(); // 白板名稱 → 標題
for (const { board, title } of data.commands) {
  if (typeof board === 'string' && board && (!titles.has(board) || title)) titles.set(board, typeof title === 'string' ? title : board);
}
const player = createPlayer({
  mode: 'review',
  language: lessonLanguage(data.head),
  frameNonce: nonce,
  boardList: [...titles].map(([board, title]) => ({ board, title })),
  chosen: data.chosen,
  wrote: data.wrote,
  assets: data.assets,
  webCheck: data.webCheck,
  loadBlueprint: async () => data.blueprint,
  onTocJump: (board) => player.fastForwardTo(board),
  // 播到結尾就是下課了：拿掉暫停鈕
  onIdle: () => player.setEnded(true),
});
player.enqueue(data.commands);
