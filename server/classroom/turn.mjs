// `turn`：送出一回合前的驗證與寫入。整回合只要一條不合格就整批拒收。
import path from 'node:path';
import { appendJsonl, FILES, LessonError, withLockSync, readCommands, readEvents, readBlueprint, latestTurn, openTurn, hasEnded } from '../library/store.mjs';
import { parseBoard, matchBoard } from '../../shared/board/board.mjs';
import { graphProblems } from '../../shared/board/plot/graph.mjs';
import { ASK_KINDS, asksToWrite, charCount, DEFAULT_LANGUAGE, isPicture, isQuestionNote, nonEmpty, SVG_FORBIDDEN } from '../../shared/rules.mjs';
import { INTERACTIVE, isInteractive, isPlaceholder, valuesProblem } from '../../shared/board/interactive.mjs';
import { interactiveProblems, placeholderProblems } from './interactive.mjs';
import { readApiKey } from './illustrate.mjs';

const COMMANDS = ['say', 'note', 'show', 'mark', 'rest', 'ask'];
const PLACES = ['body', 'question', 'recap'];
const FIGURES = ['sketch', 'plot', 'picture', 'play'];
/** 每一種標法能用的顏色。 */
const MARK_COLORS = { marker: ['yellow', 'green'], ring: ['blue', 'red'] };
/** 一段講稿（邊畫邊講的每一步也是）、write 的 task 最多幾字。英文算字母，同樣的意思大約是中文的三倍。 */
export const WORD_LIMITS = { 'zh-Hant': { words: 120, task: 60 }, en: { words: 360, task: 180 } };
const REST_MAX = 10;
// AI 插圖的限制
const PICTURE = { describeMax: 400, perTurn: 1, perLesson: 6 };
// 結構圖 viewBox 的寬高範圍
const VIEWBOX = { w: [240, 680], h: [180, 480] };

/** 結構圖 SVG 的問題：根元素 viewBox、危險元素與屬性。 */
export function svgProblems(svg) {
  const p = [];
  const root = /^\s*(?:<\?xml[^>]*>\s*)?(?:<!--[\s\S]*?-->\s*)*<svg\b([^>]*)>/i.exec(svg);
  if (!root) p.push('svg 的根元素要是 <svg>');
  else {
    const vb = /\bviewBox\s*=\s*(?:"([^"]*)"|'([^']*)')/.exec(root[1]);
    const nums = vb ? (vb[1] ?? vb[2]).trim().split(/[\s,]+/).map(Number) : [];
    const [x, y, width, height] = nums;
    const ok = nums.length === 4 && x === 0 && y === 0 && width >= VIEWBOX.w[0] && width <= VIEWBOX.w[1] && height >= VIEWBOX.h[0] && height <= VIEWBOX.h[1];
    if (!ok) p.push(`svg 根元素的 viewBox 要是 0 0 W H，W 在 ${VIEWBOX.w.join('–')}、H 在 ${VIEWBOX.h.join('–')}（建議 0 0 400 300），收到 ${JSON.stringify(vb ? (vb[1] ?? vb[2]) : null)}`);
  }
  const body = svg.replace(/<!--[\s\S]*?-->/g, '');
  for (const m of body.matchAll(/<\s*\/?\s*([A-Za-z][\w:.-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g)) {
    const local = m[1].split(':').pop().toLowerCase();
    if (SVG_FORBIDDEN.includes(local)) p.push(`svg 不可以有 <${m[1]}> 元素`);
    for (const a of m[2].matchAll(/([^\s=/"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) {
      const name = a[1];
      const value = a[2] ?? a[3] ?? a[4] ?? '';
      if (/^on/i.test(name)) p.push(`svg 不可以有 ${name} 屬性`);
      if (/^(xlink:)?href$/i.test(name) && !value.trim().startsWith('#')) p.push(`svg 的 ${name} 只能指向 # 開頭的內部錨點：${value}`);
      if (/url\(\s*(?!['"]?\s*#)/i.test(value)) p.push(`svg 的 ${name} 裡 url( 只能指向 # 開頭的內部錨點`);
    }
  }
  return [...new Set(p)];
}

/** 最外層 data-layer 群組的名稱，照文件順序（跟播放器的 topLayers 同一個定義）。 */
function outerLayers(svg) {
  const names = [];
  const open = []; // 目前打開的 <g>：是不是有 data-layer
  for (const m of svg.replace(/<!--[\s\S]*?-->/g, '').matchAll(/<(\/?)g\b((?:[^>"']|"[^"]*"|'[^']*')*)>/gi)) {
    if (m[1]) {
      open.pop();
      continue;
    }
    const d = /\bdata-layer\s*=\s*(?:"([^"]*)"|'([^']*)')/.exec(m[2]);
    if (d && !open.includes(true)) names.push(d[1] ?? d[2]);
    if (!/\/\s*$/.test(m[2])) open.push(Boolean(d));
  }
  return names;
}

/** 講的話：有字，而且不超過上限。 */
function wordsProblems(at, words, limits) {
  if (!nonEmpty(words)) return [`${at}要有 words（要講的話）`];
  return charCount(words) > limits.words ? [`${at}的 words 超過 ${limits.words} 字（${charCount(words)} 字）`] : [];
}

/** 老師操作互動圖的 walk：[{set, words}]。 */
function playWalkProblems(walk, limits) {
  if (!Array.isArray(walk) || !walk.length || walk.length > INTERACTIVE.stepsMax) return [`walk 要是 1 到 ${INTERACTIVE.stepsMax} 項的陣列，每項是 {set, words}`];
  return walk.flatMap((s, i) => {
    const at = `walk 第 ${i + 1} 項`;
    if (!s || typeof s !== 'object') return [`${at}要是 {set, words}`];
    const problem = valuesProblem(s.set);
    return [...(problem ? [`${at}的 set ${problem}`] : []), ...wordsProblems(at, s.words, limits)];
  });
}

/** 邊畫邊講的 walk：[{layer, words}]，layer 是圖裡最外層群組的名稱。 */
function walkProblems(c, limits) {
  if (c.as === 'play') return playWalkProblems(c.walk, limits);
  if (c.as !== 'sketch') return ['walk 只能用在 as 是 sketch 或 play 的圖'];
  if (!Array.isArray(c.walk) || !c.walk.length) return ['walk 要是非空陣列，每項是 {layer, words}'];
  const p = [];
  const layers = outerLayers(String(c.svg ?? ''));
  const used = new Set();
  c.walk.forEach((s, i) => {
    const at = `walk 第 ${i + 1} 項`;
    if (!s || typeof s !== 'object') return void p.push(`${at}要是 {layer, words}`);
    const count = layers.filter((x) => x === s.layer).length;
    if (!count) p.push(`${at}的 layer ${JSON.stringify(s.layer)} 不是圖裡最外層的 data-layer 群組，只有：${layers.join('、') || '（沒有群組）'}`);
    else if (count > 1) p.push(`${at}的 layer「${s.layer}」在圖裡有 ${count} 個同名群組，名稱要唯一`);
    if (used.has(s.layer)) p.push(`${at}的 layer「${s.layer}」重複`);
    used.add(s.layer);
    p.push(...wordsProblems(at, s.words, limits));
  });
  return p;
}

/**
 * 把指令紀錄套用到狀態。blocks：每個 id 是哪一種、在哪塊白板、目前的板書、是不是占位；boards：每塊白板的標題。
 * 後面兩個只看 turn 這一回合：asked 是題目的 id；content 是最後新放上去的板書或圖在哪塊白板（今日重點和換掉舊內容的不算）。
 */
function stateOf(commands, turn) {
  const state = { blocks: new Map(), boards: new Map(), asked: null, content: null };
  for (const c of commands) applyToState(state, c, c.turn === turn);
  return state;
}

function applyToState(state, c, thisTurn) {
  if (c.do !== 'note' && c.do !== 'show') return;
  if (!state.boards.has(c.board)) state.boards.set(c.board, c.title);
  if (thisTurn && isQuestionNote(c)) state.asked ??= c.id;
  else if (thisTurn && !state.blocks.has(c.id) && c.place !== 'recap') state.content = c.board;
  state.blocks.set(c.id, { do: c.do, place: c.place, board: c.board, root: c.do === 'note' ? parseBoard(String(c.html ?? '')).root : null, placeholder: isPlaceholder(c) });
}

/** note 與 show 共用的：id、board、title，以及用同一個 id 換掉內容時哪些要跟原來一樣。 */
function placedProblems(c, state) {
  const p = [];
  if (!nonEmpty(c.id)) p.push('缺少 id（這塊內容的名字）');
  if (c.title !== undefined && !nonEmpty(c.title)) p.push('title 要是非空字串');
  if (!nonEmpty(c.board)) return [...p, '缺少 board（放在哪一塊白板）'];
  const title = state.boards.get(c.board);
  if (!state.boards.has(c.board)) {
    if (c.title === undefined) p.push(`白板 ${c.board} 第一次出現，要帶 title`);
  } else if (c.title !== undefined && c.title !== title) p.push(`白板 ${c.board} 的 title 要跟第一次一樣（「${title}」）`);
  const prev = nonEmpty(c.id) && state.blocks.get(c.id);
  if (!prev) return p;
  if (isQuestionNote(c)) p.push(`id ${c.id} 已經用過，每一題都要用新的 id`);
  else if (prev.do !== c.do || prev.board !== c.board || (c.do === 'note' && prev.place !== c.place)) {
    p.push(`id ${c.id} 已經是 ${prev.board} 白板上的 ${prev.do}${prev.place ? `（place 是 ${prev.place}）` : ''}，再出現時 do、board${prev.place ? '、place' : ''} 都要一樣`);
  }
  return p;
}

/** 題目：每回合一塊，放在這回合其他板書和圖之後、同一塊白板上；收尾回合不能有。 */
function questionOrderProblems(c, state, closing) {
  if (isQuestionNote(c)) {
    if (closing) return ['收尾回合不能有題目（place 是 question）'];
    if (state.asked !== null) return [`一回合只能有一塊題目（這回合已經有 ${state.asked}）`];
    return state.content !== null && state.content !== c.board ? [`題目的 board 要跟這回合最後一塊板書或圖一樣（${state.content}）`] : [];
  }
  const adds = (c.do === 'show' || c.place === 'body') && !state.blocks.has(c.id);
  return state.asked !== null && adds ? ['題目後面不能再放新的板書或圖，要放在題目之前'] : [];
}

function showProblems(c, state, part, limits) {
  const prev = state.blocks.get(c.id);
  if (c.soon !== undefined) return placeholderProblems(c, { part, prev });
  const p = [];
  if (c.place !== undefined) p.push('show 不能帶 place：圖固定放在圖那一欄，place 只給 note 用');
  if (prev?.placeholder && !['play', 'sketch'].includes(c.as)) p.push(`${c.id} 是占位，只能換成 play 或 sketch`);
  if (c.caption !== undefined && typeof c.caption !== 'string') p.push('caption 要是字串');
  if (c.walk !== undefined) p.push(...walkProblems(c, limits));
  if (c.as === 'play') p.push(...interactiveProblems(c));
  if (c.as === 'sketch' || c.as === 'play') {
    if (typeof c.svg !== 'string') p.push(`${c.as} 要帶 svg${c.as === 'play' ? '（互動圖不能用時顯示的靜態圖）' : ''}`);
    else p.push(...svgProblems(c.svg));
  } else if (c.as === 'plot') p.push(...graphProblems(c.plot));
  else if (c.as === 'picture') {
    if (!nonEmpty(c.describe)) p.push('picture 要帶 describe（描述畫面內容與要出現的標籤字）');
    else if (charCount(c.describe) > PICTURE.describeMax) p.push(`picture 的 describe 最多 ${PICTURE.describeMax} 字（${charCount(c.describe)} 字）`);
  }
  return p;
}

function markProblems(c, state) {
  const p = [];
  if (!Object.hasOwn(MARK_COLORS, c.with)) p.push(oneOf('with', Object.keys(MARK_COLORS), c.with));
  else if (!MARK_COLORS[c.with].includes(c.color)) p.push(oneOf(`with 是 ${c.with} 時，color`, MARK_COLORS[c.with], c.color));
  if (!nonEmpty(c.words)) p.push('缺少 words（要標的字）');
  const target = state.blocks.get(c.on);
  if (!nonEmpty(c.on)) p.push('缺少 on（要標哪一塊板書的 id）');
  else if (!target) p.push(`on 指的 ${c.on} 要是排在前面的 note（同一回合前面或更早的回合）`);
  else if (target.do !== 'note') p.push(`on 指的 ${c.on} 是 ${target.do}，只能標 note`);
  else if (nonEmpty(c.words) && !matchBoard(target.root, c.words)) p.push(`在 ${c.on} 找不到要標的字「${c.words}」`);
  return p;
}

function askProblems(c, limits) {
  if (!ASK_KINDS.includes(c.about)) return [oneOf('about', ASK_KINDS, c.about)];
  const p = [];
  const [min, max] = asksToWrite(c) ? [1, 2] : [2, 3];
  if (!Array.isArray(c.options) || c.options.length < min || c.options.length > max) p.push(`about 是 ${c.about} 時 options 要 ${min}–${max} 個${asksToWrite(c) ? '，放寫不出來時的退路，例如「先給我提示」' : ''}`);
  else if (!c.options.every(nonEmpty)) p.push('options 的每一項都要是非空字串');
  if (c.task === undefined) return p;
  if (!asksToWrite(c)) p.push('task 只有 about 是 write 時能用');
  else if (!nonEmpty(c.task)) p.push('task 要是非空字串，寫出要學習者寫什麼');
  else if (charCount(c.task) > limits.task) p.push(`task 最多 ${limits.task} 字（${charCount(c.task)} 字）`);
  return p;
}

const oneOf = (field, allowed, value) => `${field} 只能是 ${allowed.join('、')}，收到 ${JSON.stringify(value)}`;

function checkCommand(c, state, { part, closing, limits = WORD_LIMITS[DEFAULT_LANGUAGE] }) {
  if (!c || typeof c !== 'object' || Array.isArray(c)) return ['要是一個 JSON 物件'];
  switch (c.do) {
    case 'say':
      return wordsProblems('say ', c.words, limits);
    case 'note': {
      if (!PLACES.includes(c.place)) return [oneOf('place', PLACES, c.place)];
      const board = typeof c.html === 'string' ? parseBoard(c.html).problems : ['note 要有 html（板書內容）'];
      return [...placedProblems(c, state), ...questionOrderProblems(c, state, closing), ...board, ...(isQuestionNote(c) && !nonEmpty(c.html) ? ['題目不能是空的'] : [])];
    }
    case 'show':
      if (!FIGURES.includes(c.as)) return [oneOf('as', FIGURES, c.as)];
      return [...placedProblems(c, state), ...questionOrderProblems(c, state, closing), ...showProblems(c, state, part, limits)];
    case 'mark':
      return markProblems(c, state);
    case 'rest':
      return Number.isFinite(c.seconds) && c.seconds >= 0 && c.seconds <= REST_MAX ? [] : [`seconds 要是 0 到 ${REST_MAX} 的數字，收到 ${JSON.stringify(c.seconds)}`];
    case 'ask':
      return closing ? ['收尾回合不能有 ask'] : askProblems(c, limits);
    default:
      return [oneOf('do', COMMANDS, c.do)];
  }
}

/** 互動圖的數量：都算 id；占位算進這回合，換成完整的互動圖才算進這堂課。 */
function interactiveCountProblems(history, cmds, turn) {
  const ids = (list) => new Set(list.filter(isInteractive).map((c) => c.id));
  const incoming = ids(cmds);
  if (!incoming.size) return [];
  const p = [];
  const mine = ids([...history.filter((c) => c.turn === turn), ...cmds]);
  if (mine.size > INTERACTIVE.perTurn) p.push(`一回合最多 ${INTERACTIVE.perTurn} 個互動圖（這回合用了 ${[...mine].join('、')}）`);
  const before = ids(history.filter((c) => !isPlaceholder(c)));
  if (new Set([...before, ...incoming]).size > INTERACTIVE.perLesson) p.push(`一堂課最多 ${INTERACTIVE.perLesson} 個互動圖（已經用了 ${[...before].join('、')}），改寫這幾個可以`);
  return p;
}

/** 插圖的數量與 key；這回合前面已經送出的也算。 */
function pictureProblems(history, cmds, hasImageKey, turn) {
  const pics = cmds.filter(isPicture).length;
  if (!pics) return [];
  const p = [];
  const sent = history.filter((c) => c.turn === turn && isPicture(c)).length;
  // 沒有 key 時插圖一定生不出來：先擋下來，白板頁才不會出現「插圖沒畫成」
  if (!hasImageKey) p.push('沒有生圖 key，不能用 picture：改用 as:"sketch" 畫 SVG 場景（見 whiteboard-dsl.md）');
  if (sent + pics > PICTURE.perTurn) p.push(`一回合最多 ${PICTURE.perTurn} 張 picture（這回合 ${sent + pics} 張）`);
  const before = history.filter(isPicture).length;
  if (before + pics > PICTURE.perLesson) p.push(`一堂課最多 ${PICTURE.perLesson} 張 picture（已經有 ${before} 張）`);
  return p;
}

/** 這個結尾要先有題目；next 可有可無。 */
export const needsQuestion = (c) => c?.do === 'ask' && (c.about === 'quiz' || c.about === 'write');

/**
 * 逐條檢查（網頁上課）：history 含這回合已經寫好的指令，turn 是正在寫的回合。回傳這一條的問題。
 * 整回合才看得出來的（有沒有 ask、ask 之前有沒有題目）由呼叫端處理。
 */
export function checkNextCommand({ history, hasImageKey, turn, closing, language }, c) {
  return [
    ...checkCommand(c, stateOf(history, turn), { part: false, closing, limits: WORD_LIMITS[language] }),
    ...pictureProblems(history, [c], hasImageKey, turn),
    ...interactiveCountProblems(history, [c], turn),
  ];
}

/**
 * 驗證整回合，回傳問題清單（每條寫出第幾條）。純函式：歷史紀錄由呼叫端讀好傳進來。
 * lesson：{history: 指令紀錄, events: 事件紀錄, hasBlueprint, hasImageKey: 讀得到生圖 key}
 */
export function checkTurn(lesson, cmds, { final, part = false }) {
  const { history, events, hasBlueprint, hasImageKey } = lesson;
  const ended = hasEnded(events);
  const finalDone = history.some((c) => c.closing);
  const problems = [];
  if (finalDone) problems.push('已經送過收尾回合，不能再送任何回合');
  else if (final && !ended) problems.push('還沒有下課（lesson_ended），不能送收尾回合；先執行 end');
  else if (!final && ended) problems.push('已經下課，只能送收尾回合（turn --final）');
  if (!final && !hasBlueprint) problems.push('還沒寫教案：先用 plan 寫好教案再送回合');
  if (final && part) problems.push('--part 不能跟 --final 一起用：收尾回合一次送完');
  if (cmds.length === 0) problems.push('回合是空的');

  // 同一回合分兩段送時，前段的插圖、互動圖與題目也算進這回合
  const turn = turnFor(history, final);
  const state = stateOf(history, turn);
  cmds.forEach((c, i) => {
    for (const msg of checkCommand(c, state, { part, closing: final })) problems.push(`第 ${i + 1} 條（${c?.do ?? '?'}）：${msg}`);
    // 格式錯的指令已經列進問題；能定位的仍記進狀態，後面的檢查才看得到它
    if (c && typeof c === 'object' && nonEmpty(c.id) && nonEmpty(c.board)) applyToState(state, c, true);
  });
  // 張數要整回合一起算，算完再說是哪幾條
  const linesOf = (test) => `第 ${cmds.flatMap((c, i) => (test(c) ? [i + 1] : [])).join('、')} 條（show）：`;
  problems.push(...pictureProblems(history, cmds, hasImageKey, turn).map((msg) => linesOf(isPicture) + msg));
  problems.push(...interactiveCountProblems(history, cmds, turn).map((msg) => linesOf(isInteractive) + msg));
  // 前段送的占位，要在同一回合收尾前換上完整的圖
  if (!part && !final) for (const [id, block] of state.blocks) if (block.placeholder) problems.push(`占位 ${id} 還沒換上：後段要用同一個 id 送完整的 play 或 sketch`);
  const asks = cmds.map((c, i) => (c?.do === 'ask' ? i : -1)).filter((i) => i >= 0);
  if (final) {
    if (!cmds.some((c) => c?.do === 'say')) problems.push('收尾回合至少要有一條 say');
  } else if (part) {
    if (asks.length) problems.push(`第 ${asks[0] + 1} 條：--part 是回合的前段，ask 留到後段`);
  } else if (cmds.length) {
    for (const i of asks) if (i !== cmds.length - 1) problems.push(`第 ${i + 1} 條：ask 只能放在回合最後`);
    if (asks.at(-1) !== cmds.length - 1) problems.push(`一般回合要以剛好一個 ask 結尾（第 ${cmds.length} 條不是）`);
    else if (needsQuestion(cmds.at(-1)) && state.asked === null) problems.push(`about 是 ${cmds.at(-1).about} 的回合要有題目：在 ask 之前加一條 place 是 question 的 note`);
  }
  return problems;
}

/** 這次送的是第幾回合：接著還沒收尾的那一回合，或開新的。 */
const turnFor = (history, final) => (!final && openTurn(history)) || latestTurn(history) + 1;

function parseLines(input) {
  const cmds = [];
  const problems = [];
  input.split(/\r?\n/).filter((l) => l.trim()).forEach((line, i) => {
    try {
      cmds.push(JSON.parse(line));
    } catch {
      problems.push(`第 ${i + 1} 條：不是合法的 JSON`);
      cmds.push(null);
    }
  });
  return { cmds, problems };
}

/**
 * `turn`：拿鎖、依檔案現況驗證、補上 turn／n／closing 後一次寫完。
 * part：只送這回合的前段（文字先出），同一回合的下一次 turn 接著寫，直到以 ask 收尾。
 */
export function submitTurn(dir, input, { final = false, part = false } = {}) {
  const { cmds, problems: parseProblems } = parseLines(input);
  return withLockSync(dir, () => {
    const history = readCommands(dir);
    const lesson = { history, events: readEvents(dir), hasBlueprint: readBlueprint(dir) !== null, hasImageKey: Boolean(readApiKey()) };
    const problems = parseProblems.length ? parseProblems : checkTurn(lesson, cmds, { final, part });
    if (problems.length) throw new LessonError(`整回合拒收：\n- ${problems.join('\n- ')}`);
    const turn = turnFor(history, final);
    const start = nextInTurn(history, turn);
    appendJsonl(path.join(dir, FILES.commands), cmds.map((c, i) => ({ ...c, turn, n: start + i, closing: final })));
    return { turn, count: cmds.length, ...(part ? { part: true } : {}) };
  });
}

/** 這一回合的下一條是第幾條，從 0 開始。 */
export const nextInTurn = (commands, turn) => Math.max(-1, ...commands.filter((c) => c.turn === turn).map((c) => c.n)) + 1;
