// 板書（note 的 HTML）：解析、允許清單、純文字擷取、比對要標的字。
// 課堂工具驗證與播放器渲染、比對共用這一份。全部是純函式：沒有副作用、不丟錯，不合格的內容回報在 problems 或回傳 null。

const BOARD_TAGS = ['h1', 'h2', 'h3', 'p', 'br', 'b', 'strong', 'em', 'code', 'pre', 'ul', 'ol', 'li', 'span'];
const BOARD_COLORS = ['#B4472A', '#2563A8', '#3B7D4F', '#2A3140'];
const LINE_END_TAGS = ['p', 'li', 'h1', 'h2', 'h3', 'pre'];
const LITERAL_TAGS = ['code', 'pre'];
const RAW_TEXT_TAGS = ['script', 'style', 'textarea', 'title', 'xmp', 'iframe', 'noscript', 'noembed', 'noframes'];
const NAMED_ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: '\u00a0' };
const ENTITY_RE = /&([A-Za-z][A-Za-z0-9]*|#[0-9]+|#[xX][0-9A-Fa-f]+);/g;
const TAG_RE = /<!--[\s\S]*?-->|<(\/?)([A-Za-z][A-Za-z0-9-]*)((?:\s+[^\s"'>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*(\/?)>/g;
const ATTR_RE = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

/** 一段文字或一個數學式。atom 是它的第一格在整塊板書裡的位置。 */
export type BoardPiece = { kind: 'text'; s: string; atom: number } | { kind: 'math'; tex: string; atom: number };
/** 一個標籤；color 只有 span 有。 */
export interface BoardElement { tag: string; color?: string; children: BoardNode[]; pieces?: undefined }
/** 解析後的一個節點：標籤，或連著的文字與數學式。 */
export type BoardNode = BoardElement | { pieces: BoardPiece[] };

/** span 的 style 合格時回傳正規化的色碼，否則 null。 */
function boardSpanColor(style: string): string | null {
  const m = /^\s*color\s*:\s*(#[0-9A-Fa-f]{6})\s*;?\s*$/i.exec(style);
  if (!m) return null;
  const hex = m[1].toUpperCase();
  return BOARD_COLORS.includes(hex) ? hex : null;
}

function decodeEntities(raw: string): string {
  return raw.replace(ENTITY_RE, (whole: string, name: string) => {
    if (name[0] === '#') {
      const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : whole;
    }
    return Object.hasOwn(NAMED_ENTITIES, name) ? NAMED_ENTITIES[name] : whole;
  });
}

/**
 * 把一段文字切成一般文字與 `$…$` 數學式；`\$` 是一般的錢字號。
 * 開頭的 `$` 後面、結尾的 `$` 前面不能是空白，結尾的後面不能接數字：老師忘了寫 `\$` 時，「$1 … $12」才不會變成一串數學字。
 */
function splitMath(text: string, literal: boolean): BoardPiece[] {
  if (literal) return [{ kind: 'text', s: text.replace(/\\\$/g, '$'), atom: 0 }];
  const pieces: BoardPiece[] = [];
  let buf = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '\\' && text[i + 1] === '$') {
      buf += '$';
      i++;
    } else if (ch === '$') {
      let j = i + 1;
      while (j < text.length && !(text[j] === '$' && text[j - 1] !== '\\')) j++;
      const tex = text.slice(i + 1, j);
      if (j < text.length && /^\S(?:[\s\S]*\S)?$/.test(tex) && !/[0-9]/.test(text[j + 1] ?? '')) {
        if (buf) pieces.push({ kind: 'text', s: buf, atom: 0 });
        buf = '';
        pieces.push({ kind: 'math', tex, atom: 0 });
        i = j;
      } else buf += ch;
    } else buf += ch;
  }
  if (buf) pieces.push({ kind: 'text', s: buf, atom: 0 });
  return pieces;
}

/**
 * 解析板書 HTML。回傳 `{root, problems}`：
 * - root：只含允許元素的樹，元素是 `{tag, color?, children}`，文字是 `{pieces}`；不允許的元素連同裡面的內容一起丟掉。
 * - problems：驗證用的問題清單（不允許的標籤、屬性、具名實體）。
 * 每個 piece 帶 `atom`：文字 piece 每個字元一格、數學式整個一格，播放器靠它把純文字位置對回畫面。
 */
export function parseBoard(html: string): { root: BoardElement; problems: string[] } {
  const problems: string[] = [];
  const root: BoardElement = { tag: '#root', children: [] };
  /** 還開著的元素；dropped 的不放進樹裡，裡面的也是。 */
  const stack = [{ node: root, tag: '#root', dropped: false }];
  const top = () => stack[stack.length - 1];
  let literalDepth = 0;
  const addText = (raw: string): void => {
    if (!raw) return;
    for (const m of raw.matchAll(ENTITY_RE)) {
      if (m[1][0] !== '#' && !Object.hasOwn(NAMED_ENTITIES, m[1])) problems.push(`不允許的 HTML 實體 &${m[1]};`);
    }
    if (top().dropped) return;
    const text = decodeEntities(raw.replace(/[\n\t\r]/g, ' '));
    top().node.children.push({ pieces: splitMath(text, literalDepth > 0) });
  };
  let pos = 0;
  TAG_RE.lastIndex = 0;
  for (let m: RegExpExecArray | null; (m = TAG_RE.exec(html)); ) {
    addText(html.slice(pos, m.index));
    pos = TAG_RE.lastIndex;
    if (m[0].startsWith('<!--')) continue;
    const closing = m[1] === '/';
    const tag = m[2].toLowerCase();
    const allowed = BOARD_TAGS.includes(tag);
    if (closing) {
      if (!allowed) problems.push(`不允許的標籤 </${tag}>`);
      const k = stack.map((s) => s.tag).lastIndexOf(tag);
      if (k > 0) {
        for (const s of stack.splice(k)) if (LITERAL_TAGS.includes(s.tag) && !s.dropped) literalDepth--;
      }
      continue;
    }
    if (!allowed) {
      problems.push(`不允許的標籤 <${tag}>`);
      if (RAW_TEXT_TAGS.includes(tag)) {
        const end = html.toLowerCase().indexOf(`</${tag}`, pos);
        const close = end < 0 ? html.length : html.indexOf('>', end) + 1 || html.length;
        pos = close;
        TAG_RE.lastIndex = close;
        continue;
      }
      if (m[4] !== '/' && tag !== 'br') stack.push({ node: { tag, children: [] }, tag, dropped: true });
      continue;
    }
    const node: BoardElement = { tag, children: [] };
    for (const a of (m[3] || '').matchAll(ATTR_RE)) {
      const name = a[1].toLowerCase();
      const value = a[2] ?? a[3] ?? a[4] ?? '';
      if (tag === 'span' && name === 'style') {
        const color = boardSpanColor(value);
        if (color) node.color = color;
        else problems.push(`span 的 style 只能是一個 color，色碼限 ${BOARD_COLORS.join('、')}：${value}`);
      } else problems.push(`不允許的屬性 <${tag} ${name}>`);
    }
    const dropped = top().dropped;
    if (!dropped) top().node.children.push(node);
    if (tag === 'br') continue;
    stack.push({ node, tag, dropped });
    if (LITERAL_TAGS.includes(tag) && !dropped) literalDepth++;
  }
  addText(html.slice(pos));
  let atom = 0;
  const number = (n: BoardNode): void => {
    if (n.pieces) for (const p of n.pieces) {
      p.atom = atom;
      atom += p.kind === 'math' ? 1 : p.s.length;
    }
    else n.children.forEach(number);
  };
  number(root);
  return { root, problems };
}

/** 整理要標的字（words），再拿去板書純文字裡找：每行內空白合併、去頭尾、丟空行。 */
function normalizeLines(text: string): string {
  return text
    .split('\n')
    .map((l) => l.replace(/[^\S\n]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

/**
 * 板書純文字：`{text, atoms, math}`，atoms[i] 是 text[i] 對到的格（換行是 -1），
 * math[i] 表示 text[i] 屬於數學式。
 */
function boardText(root: BoardNode): { text: string; atoms: number[]; math: boolean[] } {
  interface Char { ch: string; atom: number; math?: boolean }
  const chars: Char[] = [];
  const walk = (n: BoardNode): void => {
    if (n.pieces) {
      for (const p of n.pieces) {
        if (p.kind === 'math') for (const ch of `$${p.tex}$`) chars.push({ ch, atom: p.atom, math: true });
        else for (let i = 0; i < p.s.length; i++) chars.push({ ch: p.s[i], atom: p.atom + i, math: false });
      }
      return;
    }
    if (n.tag === 'br') {
      chars.push({ ch: '\n', atom: -1 });
      return;
    }
    n.children.forEach(walk);
    if (LINE_END_TAGS.includes(n.tag)) chars.push({ ch: '\n', atom: -1 });
  };
  walk(root);
  // 第 5 步，同時保留每個字對到的格
  const lines: Char[][] = [[]];
  for (const c of chars) {
    if (c.ch === '\n') lines.push([]);
    else lines[lines.length - 1].push(c);
  }
  const out: Char[] = [];
  for (const line of lines) {
    const kept: Char[] = [];
    for (const c of line) {
      const ws = /\s/.test(c.ch);
      if (ws && (kept.length === 0 || kept[kept.length - 1].ch === ' ')) continue;
      kept.push(ws ? { ...c, ch: ' ' } : c);
    }
    while (kept.length && kept[kept.length - 1].ch === ' ') kept.pop();
    if (!kept.length) continue;
    if (out.length) out.push({ ch: '\n', atom: -1, math: false });
    out.push(...kept);
  }
  return { text: out.map((c) => c.ch).join(''), atoms: out.map((c) => c.atom), math: out.map((c) => Boolean(c.math)) };
}

/** 「A.」「(b)」「C、」這類選項開頭：字母在第一或第二個群組。 */
const LETTER_RE = /^(?:[(（]([A-Za-z])[)）]|([A-Za-z])[.．)）、:：])/;

/**
 * 有序清單的每一項都已經依序以 A、B、C…（或 a、b、c…）開頭：考題的選項。
 * 播放器拿掉這種清單的數字，畫面才不會變成「1. A.」。
 * 錯誤：不是 `<ol>`、沒有項目或認不出時回傳 false，不丟錯。副作用：無。
 */
export function letteredList(node: BoardNode | undefined): boolean {
  if (!node || node.pieces || node.tag !== 'ol') return false;
  const items = node.children.filter((c) => !c.pieces && c.tag === 'li');
  if (!items.length) return false;
  const letters = items.map((li) => {
    const m = LETTER_RE.exec(boardText(li).text);
    return m ? m[1] ?? m[2] : '';
  }).join('');
  const start = (letters[0] === 'a' ? 'a' : 'A').charCodeAt(0); // 大小寫跟第一項一樣
  return letters.length === items.length && [...letters].every((ch, i) => ch.charCodeAt(0) === start + i);
}

/** 板書 HTML 的純文字。 */
export function plainText(html: string): string {
  return boardText(parseBoard(html).root).text;
}

/**
 * 在板書裡找 words 這段字第一次出現的位置；碰到數學式時整個數學式一起算。
 * 找不到回傳 null；找到回傳 `{start, end, lines}`，lines 是每一行要標的格範圍 `[from, to)`。
 */
export function matchBoard(root: BoardNode, words: unknown): { start: number; end: number; lines: [from: number, to: number][] } | null {
  const needle = normalizeLines(String(words));
  if (!needle) return null;
  const { text, atoms, math } = boardText(root);
  let start = text.indexOf(needle);
  if (start < 0) return null;
  let end = start + needle.length;
  while (start > 0 && math[start] && math[start - 1] && atoms[start - 1] === atoms[start]) start--;
  while (end < text.length && math[end - 1] && math[end] && atoms[end] === atoms[end - 1]) end++;
  const lines: [number, number][] = [];
  let cur: [number, number] | null = null;
  for (let i = start; i < end; i++) {
    if (atoms[i] < 0) {
      cur = null;
      continue;
    }
    if (!cur) {
      cur = [atoms[i], atoms[i] + 1];
      lines.push(cur);
    } else cur[1] = Math.max(cur[1], atoms[i] + 1);
  }
  return { start, end, lines };
}
