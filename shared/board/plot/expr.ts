// 函數式解析器：課堂工具驗證與播放器畫圖共用這一份。
// 不用 eval／new Function：只認得列出來的運算子、常數與函數。

type Fn = (x: number) => number;
/** 一個字：type 是 num、id，或符號本身。 */
type Token = { type: 'num'; value: number; text: string } | { type: 'id'; value: string; text: string } | { type: 'sign'; text: string };

const FUNCS: Record<string, Fn> = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan, sqrt: Math.sqrt, abs: Math.abs,
  ln: Math.log, exp: Math.exp, log: Math.log10,
};
const CONSTS: Record<string, number> = { pi: Math.PI, e: Math.E };

class ExprError extends Error {}

function tokenize(src: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    const num = /^(?:\d+(?:\.\d*)?|\.\d+)/.exec(src.slice(i));
    if (num) {
      const after = src.slice(i + num[0].length);
      const power = /^[eE][+-]?\d+/.exec(after);
      if (power) throw new ExprError(`不支援科學記號：${num[0]}${power[0]}，請改寫成乘法或小數`);
      tokens.push({ type: 'num', value: Number(num[0]), text: num[0] });
      i += num[0].length;
      continue;
    }
    const id = /^[A-Za-z]+/.exec(src.slice(i));
    if (id) {
      tokens.push({ type: 'id', value: id[0], text: id[0] });
      i += id[0].length;
      continue;
    }
    if ('+-*/^()'.includes(ch)) {
      tokens.push({ type: 'sign', text: ch });
      i++;
      continue;
    }
    throw new ExprError(`看不懂的字元「${ch}」`);
  }
  return tokens;
}

/** 解析函數式；成功回傳 `{ok:true, fn}`，寫法不合時回傳 `{ok:false, error}`（不丟錯）。沒有副作用。 */
export function compileExpr(src: unknown): { ok: true; fn: Fn } | { ok: false; error: string } {
  try {
    if (typeof src !== 'string' || !src.trim()) throw new ExprError('expr 是空的');
    if (/^\s*y\s*=/.test(src)) throw new ExprError('只寫等號右邊，不寫 y =');
    const tokens = tokenize(src);
    let k = 0;
    const peek = (): Token | undefined => tokens[k];
    const at = (...signs: string[]): boolean => {
      const t = peek();
      return t?.type === 'sign' && signs.includes(t.text);
    };
    const take = (sign: string): void => {
      if (!at(sign)) throw new ExprError(`語法錯誤：在「${peek()?.text ?? '結尾'}」這裡應該是「${sign}」`);
      k++;
    };
    const noImplicit = () => {
      const t = peek();
      if (t && (t.type !== 'sign' || t.text === '(')) {
        throw new ExprError(`不支援省略乘號（在「${t.text}」前面），請改寫成 2*x 這種寫法`);
      }
    };
    const expr = (): Fn => {
      let left = term();
      while (at('+', '-')) {
        const plus = at('+');
        k++;
        const a = left;
        const b = term();
        left = plus ? (x) => a(x) + b(x) : (x) => a(x) - b(x);
      }
      return left;
    };
    const term = (): Fn => {
      let left = unary();
      while (at('*', '/')) {
        const times = at('*');
        k++;
        const a = left;
        const b = unary();
        left = times ? (x) => a(x) * b(x) : (x) => a(x) / b(x);
      }
      return left;
    };
    // ^ 比負號優先、右結合：-x^2 = -(x^2)，2^-1 = 2^(-1)
    const unary = (): Fn => {
      if (at('-')) {
        take('-');
        const a = unary();
        return (x) => -a(x);
      }
      if (at('+')) {
        take('+');
        return unary();
      }
      return power();
    };
    const power = (): Fn => {
      const base = primary();
      if (at('^')) {
        take('^');
        const exp = unary();
        return (x) => Math.pow(base(x), exp(x));
      }
      return base;
    };
    const primary = (): Fn => {
      const t = peek();
      if (!t) throw new ExprError('式子不完整');
      let node: Fn;
      if (t.type === 'num') {
        k++;
        const v = t.value;
        node = () => v;
      } else if (at('(')) {
        take('(');
        node = expr();
        take(')');
      } else if (t.type === 'id') {
        k++;
        const name = t.value;
        if (Object.hasOwn(FUNCS, name)) {
          if (!at('(')) throw new ExprError(`函數要加括號，例如 ${name}(x)`);
          take('(');
          const arg = expr();
          take(')');
          const f = FUNCS[name];
          node = (x) => f(arg(x));
        } else if (name === 'x') node = (x) => x;
        else if (Object.hasOwn(CONSTS, name)) {
          const v = CONSTS[name];
          node = () => v;
        } else throw new ExprError(`不認得「${name}」：只支援 x、pi、e 與 sin cos tan sqrt abs ln exp log`);
      } else throw new ExprError(`語法錯誤：在「${t.text}」這裡應該是數字、x 或括號`);
      noImplicit();
      return node;
    };
    const fn = expr();
    if (k < tokens.length) throw new ExprError(`語法錯誤：多出「${tokens[k].text}」`);
    return { ok: true, fn };
  } catch (e) {
    if (e instanceof ExprError) return { ok: false, error: e.message };
    throw e;
  }
}
