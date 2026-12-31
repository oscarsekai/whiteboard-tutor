// 英文課測試共用：合格的英文教案、好好用英文回答的假老師。
import { choices, say, write } from './helpers.mjs';

export { plan } from './helpers.mjs';

/** 一份合格的英文教案；解答與考題放了好認的字，看得出有沒有漏。 */
export const ENGLISH_PLAN = {
  'What you will be able to do': 'Explain why Redis is fast',
  'The question we start with': 'Why can one thread beat many?',
  'The example we keep using': 'A food court with one cashier',
  'Teaching order and pictures': '- Data lives in memory\n- Red is the bottleneck, blue is the core, green is the data flow',
  'Easy mistakes': 'One thread is always slow: the bottleneck is really I/O',
  'Try it in a new situation': 'EXAM-QUESTION Why is Node.js single threaded too?',
  Sources: 'https://redis.io/docs/',
  'Full solution': 'SECRET-SOLUTION It waits for I/O with an event loop.',
};
export const ENGLISH_TITLES = Object.keys(ENGLISH_PLAN);
/** parts 換掉那幾段；給 null 就拿掉那一段。 */
export const englishPlan = (parts = {}) =>
  `${Object.entries({ ...ENGLISH_PLAN, ...parts })
    .filter(([, text]) => text !== null)
    .map(([title, text]) => `## ${title}\n${text}`)
    .join('\n\n')}\n`;

/** 給 fakeTeacher 的 handlers：全部用英文回答。 */
export function englishTeacher(more = {}) {
  let turns = 0;
  return {
    plan: (call) => call.say(englishPlan()),
    turn: (call) => {
      turns += 1;
      call.commands([
        say(`Here is part ${turns}`),
        write(`t${turns}`, `<p>Board number ${turns}</p>`, 'board', 'Redis'),
        choices(['Continue', 'Another example']),
      ]);
    },
    final: (call) => call.commands([say('That is it for today'), write('summary', '<p>Key points</p>', 'board')]),
    voice: (call) => call.say('Let me tell you slowly.'),
    ...more,
  };
}
