// 函數式解析器：課堂工具驗證與播放器畫圖共用這一份。
// 不用 eval／new Function：只認得列出來的運算子、常數與函數。

const FUNCS = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan, sqrt: Math.sqrt, abs: Math.abs,
  ln: Math.log, exp: Math.exp, log: Math.log10,
};
const CONSTS = { pi: Math.PI, e: Math.E };

class ExprError extends Error {}

function tokenize(src) {
  const tokens = [];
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
      if (/^[eE][+-]?\d/.test(after)) throw new ExprError(`不支援科學記號：${num[0]}${after.match(/^[eE][+-]?\d+/)[0]}，請改寫成乘法或小數`);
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
      tokens.push({ type: ch, text: ch });
      i++;
      continue;
    }
    throw new ExprError(`看不懂的字元「${ch}」`);
  }
  return tokens;
}

/** 解析函數式；成功回傳 `{ok:true, fn}`，寫法不合時回傳 `{ok:false, error}`（不丟錯）。沒有副作用。 */
export function compileExpr(src) {
  try {
    if (typeof src !== 'string' || !src.trim()) throw new ExprError('expr 是空的');
    if (/^\s*y\s*=/.test(src)) throw new ExprError('只寫等號右邊，不寫 y =');
    const tokens = tokenize(src);
    let k = 0;
    const peek = () => tokens[k];
    const take = (type) => {
      const t = tokens[k];
      if (!t || t.type !== type) throw new ExprError(`語法錯誤：在「${t ? t.text : '結尾'}」這裡應該是「${type}」`);
      k++;
      return t;
    };
    const noImplicit = () => {
      const t = peek();
      if (t && (t.type === 'num' || t.type === 'id' || t.type === '(')) {
        throw new ExprError(`不支援省略乘號（在「${t.text}」前面），請改寫成 2*x 這種寫法`);
      }
    };
    const expr = () => {
      let left = term();
      while (peek() && (peek().type === '+' || peek().type === '-')) {
        const op = take(peek().type).type;
        const a = left;
        const b = term();
        left = op === '+' ? (x) => a(x) + b(x) : (x) => a(x) - b(x);
      }
      return left;
    };
    const term = () => {
      let left = unary();
      while (peek() && (peek().type === '*' || peek().type === '/')) {
        const op = take(peek().type).type;
        const a = left;
        const b = unary();
        left = op === '*' ? (x) => a(x) * b(x) : (x) => a(x) / b(x);
      }
      return left;
    };
    // ^ 比負號優先、右結合：-x^2 = -(x^2)，2^-1 = 2^(-1)
    const unary = () => {
      if (peek() && peek().type === '-') {
        take('-');
        const a = unary();
        return (x) => -a(x);
      }
      if (peek() && peek().type === '+') {
        take('+');
        return unary();
      }
      return power();
    };
    const power = () => {
      const base = primary();
      if (peek() && peek().type === '^') {
        take('^');
        const exp = unary();
        return (x) => Math.pow(base(x), exp(x));
      }
      return base;
    };
    const primary = () => {
      const t = peek();
      if (!t) throw new ExprError('式子不完整');
      let node;
      if (t.type === 'num') {
        k++;
        const v = t.value;
        node = () => v;
      } else if (t.type === '(') {
        take('(');
        node = expr();
        take(')');
      } else if (t.type === 'id') {
        k++;
        const name = t.value;
        if (Object.hasOwn(FUNCS, name)) {
          if (!peek() || peek().type !== '(') throw new ExprError(`函數要加括號，例如 ${name}(x)`);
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
