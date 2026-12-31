// 終端機白板 server 收到的請求。每一條的說明就是回給白板頁的文字，照欄位順序只回第一條。
import { z } from 'zod';
import { ASK_KINDS, nonEmpty } from '../rules.ts';

const NOT_OBJECT = '要是 JSON 物件';
/** 白板頁自己取的編號，重送時認得是同一則；不是字串就當成沒給。 */
const clientId = z.string().optional().catch(undefined);
/** 回答的是哪一回合；不是數字就當成沒給，照一般發問記。 */
const answering = z.number().optional().catch(undefined);
const text = z.string().catch('');

/** `POST /event` 最外層。 */
export const eventRequest = z.looseObject({
  name: z.enum(['learner_said', 'lesson_ended'], 'name 只能是 learner_said 或 lesson_ended'), clientId,
}, NOT_OBJECT);

const TYPES = ['chat', 'quick', 'choice', 'item', 'interactive', 'terminal'] as const;
const NO_TEXT = 'text 不能是空的';
/** 學習者說的一則，每一種都有的；首頁送來的也用它檢查。 */
export const learnerSaid = z.looseObject({
  type: z.enum(TYPES, `type 只能是 ${TYPES.join('、')}`), text: z.string(NO_TEXT).refine(nonEmpty, NO_TEXT),
});

const whole = (message: string) => z.number(message).refine(Number.isInteger, message);
/** 選了選項。 */
export const chosenOption = z.looseObject({
  about: z.enum(ASK_KINDS, `choice 要帶 about（${ASK_KINDS.join('、')}）`),
  forTurn: whole('choice 要帶 forTurn'),
  optionIndex: whole('choice 要帶 optionIndex'),
});

const filled = z.string().refine(nonEmpty);
/** 點到的那一塊：剛好三個欄位、都有內容。 */
export const pointedAt = z.strictObject({ board: filled, id: filled, excerpt: filled });

/** `POST /tutor`；是不是內建的老師由呼叫的人再看，說明裡要寫出收到什麼。 */
export const tutorRequest = z.looseObject({ tutor: z.unknown(), clientId }).catch({ tutor: undefined });

/** `POST /material/url`；網址能不能用另外檢查。 */
export const materialUrlRequest = z.looseObject({ url: z.unknown().optional(), text, forTurn: answering, clientId }, NOT_OBJECT);
/** `POST /material/file` 的網址參數；檔案內容在本文。 */
export const materialFileRequest = z.object({ name: text, text, forTurn: z.coerce.number().optional().catch(undefined), clientId });
