// AI 插圖的檢查。生圖在 server/classroom/illustrate.ts。
import { charCount, nonEmpty } from '../../../rules.ts';
import type { FigureCheck } from '../figure.ts';

const DESCRIBE_MAX = 400;
const PER_TURN = 1;
const PER_LESSON = 6;

export const picture: FigureCheck = {
  problems({ describe }) {
    if (!nonEmpty(describe)) return ['picture 要帶 describe（描述畫面內容與要出現的標籤字）'];
    const size = charCount(describe);
    return size > DESCRIBE_MAX ? [`picture 的 describe 最多 ${DESCRIBE_MAX} 字（${size} 字）`] : [];
  },
  quota: {
    perTurn: PER_TURN, perLesson: PER_LESSON,
    problems(incoming, { history, turn, hasImageKey }) {
      const p: string[] = [];
      // 這回合前面已經送出的也算
      const mine = history.filter((c) => c.turn === turn).length + incoming.length;
      // 沒有 key 時插圖一定生不出來：先擋下來，白板頁才不會出現「插圖沒畫成」
      if (!hasImageKey) p.push('沒有生圖 key，不能用 picture：改用 as:"sketch" 畫 SVG 場景（見 whiteboard-dsl.md）');
      if (mine > PER_TURN) p.push(`一回合最多 ${PER_TURN} 張 picture（這回合 ${mine} 張）`);
      if (history.length + incoming.length > PER_LESSON) p.push(`一堂課最多 ${PER_LESSON} 張 picture（已經有 ${history.length} 張）`);
      return p;
    },
  },
};
